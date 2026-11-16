package com.usebounce.googlemaps

import android.content.ComponentCallbacks2
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import android.util.Log
import android.util.LruCache
import androidx.annotation.MainThread
import com.google.android.gms.maps.model.BitmapDescriptor
import com.google.android.gms.maps.model.BitmapDescriptorFactory
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.withContext
import java.net.URL

/**
 * Loads marker icons once per (icon, density) for the whole process and shares the resulting
 * descriptor between markers and maps. Hundreds of pins with a few icon variants decode a
 * few bitmaps.
 */
internal object IconLoader {
  private const val TAG = "RNGoogleMaps"
  private const val TIMEOUT_MS = 15_000

  /**
   * A loaded icon: the descriptor markers share, its size in pixels, which hit testing needs, and
   * its bitmap, which iconViews draw their images with.
   */
  class Icon(val descriptor: BitmapDescriptor, val bitmap: Bitmap) {
    val width get() = bitmap.width
    val height get() = bitmap.height
    internal val bytes get() = bitmap.allocationByteCount

    constructor(bitmap: Bitmap) : this(BitmapDescriptorFactory.fromBitmap(bitmap), bitmap)
  }

  // Sized in bytes, so a few large icons can't crowd out memory the way 64 of any size could.
  private val cache = object : LruCache<String, Icon>((Runtime.getRuntime().maxMemory() / 16).toInt()) {
    override fun sizeOf(key: String, value: Icon) = value.bytes
  }
  // The loader's own scope: a load several maps wait for must not end when one of them goes.
  private val inFlight = SharedLoads<String, Icon?>(CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate))
  // Downloads get a few threads of their own, so slow servers can't hold up bundled pins.
  private val network = Dispatchers.IO.limitedParallelism(4)

  fun key(icon: IconRecord): String = iconKey(icon.uri, icon.width, icon.height, icon.scale)

  @MainThread
  fun cached(icon: IconRecord, density: Float): Icon? = cache.get(iconCacheKey(key(icon), density))

  /** The icon, loaded or from the cache, or null if it can't be loaded. Duplicate loads share one. */
  @MainThread
  suspend fun load(context: Context, icon: IconRecord, density: Float): Icon? {
    val cacheKey = iconCacheKey(key(icon), density)
    cache.get(cacheKey)?.let { return it }
    // The shared scope outlives the caller, so it must not hold the caller's (Activity) context.
    val appContext = context.applicationContext
    return inFlight.load(cacheKey) { fetch(appContext, icon, density)?.also { cache.put(cacheKey, it) } }
  }

  /**
   * The iconView with this [key] (`MarkerRecord.lookKey`): cached, or drawn now if its images are.
   * Drawing is cheap; loading images is what has to wait.
   */
  @MainThread
  fun readyView(context: Context, nodes: List<MarkerViewNodeRecord>, key: String, density: Float): Icon? {
    val cacheKey = iconCacheKey(key, density)
    cache.get(cacheKey)?.let { return it }
    val images = HashMap<Int, Bitmap>()
    nodes.forEachIndexed { i, node ->
      if (node.type != ViewNodeType.IMAGE) return@forEachIndexed
      images[i] = node.image?.let { cached(it, density) }?.bitmap ?: return null
    }
    return draw(context, nodes, images, density)?.also { cache.put(cacheKey, it) }
  }

  /** Loads the view's images, then draws it. Null, like an icon, if any image can't be loaded. */
  @MainThread
  suspend fun loadView(context: Context, nodes: List<MarkerViewNodeRecord>, key: String, density: Float): Icon? {
    val cacheKey = iconCacheKey(key, density)
    cache.get(cacheKey)?.let { return it }
    val appContext = context.applicationContext
    val load = inFlight.getOrPut(cacheKey) {
      scope.async {
        try {
          val images = HashMap<Int, Bitmap>()
          val loads = nodes.indices.filter { nodes[it].type == ViewNodeType.IMAGE }.map { i ->
            // An image whose source JS couldn't resolve fails the view, as an unresolvable icon would.
            val icon = nodes[i].image ?: return@async null
            i to async { load(appContext, icon, density) }
          }
          for ((i, deferred) in loads) images[i] = deferred.await()?.bitmap ?: return@async null
          draw(appContext, nodes, images, density)?.also { cache.put(cacheKey, it) }
        } finally {
          inFlight.remove(cacheKey)
        }
      }
    }
    return load.await()
  }

  private fun draw(context: Context, nodes: List<MarkerViewNodeRecord>, images: Map<Int, Bitmap>, density: Float): Icon? = try {
    MarkerViewRenderer.render(context, nodes, images, density)?.let(::Icon)
  } catch (e: Throwable) {
    // OutOfMemoryError included, as for icons: one oversized view must not take the app down.
    Log.w(TAG, "Couldn't draw marker iconView", e)
    null
  }

  /** Frees cached icons under memory pressure. Markers keep the descriptors they show. */
  @MainThread
  fun trim(level: Int) {
    @Suppress("DEPRECATION")
    when {
      level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND -> cache.evictAll()
      // RUNNING_LOW and RUNNING_CRITICAL; UI_HIDDEN (leaving the app) is no reason to drop icons.
      level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW && level < ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN ->
        cache.trimToSize(cache.maxSize() / 2)
    }
  }

  private suspend fun fetch(context: Context, icon: IconRecord, density: Float): Icon? = try {
    val source = iconSource(icon.uri)
    val decoded = withContext(if (source is IconSource.Remote) network else Dispatchers.IO) {
      decode(context, source, icon, density)
    }
    val bitmap = decoded?.let { (raw, size) -> withContext(Dispatchers.Default) { scale(raw, size) } }
    // BitmapDescriptorFactory needs the Maps SDK initialised, which it is: loads only start once a
    // map is ready.
    bitmap?.let(::Icon)
  } catch (e: CancellationException) {
    throw e
  } catch (e: Throwable) {
    // OutOfMemoryError included: one oversized icon must not take the app down.
    Log.w(TAG, "Couldn't load marker icon ${icon.uri.take(100)}", e)
    null
  }

  /**
   * Decodes in two passes: the image's size first, then the pixels, subsampled to the smallest
   * power-of-two reduction that still covers the icon's size. A large image never sits in memory
   * at full size. Returns the bitmap and the exact pixel size to scale it to.
   */
  private fun decode(context: Context, source: IconSource, icon: IconRecord, density: Float): Pair<Bitmap, Pair<Int, Int>>? {
    val decode: (BitmapFactory.Options) -> Bitmap? = when (source) {
      is IconSource.Remote -> {
        // Without timeouts a stalled server would hold a loader thread, and every marker waiting
        // on this icon stays hidden, for good. Icons are small: read once, decode twice.
        val connection = URL(source.url).openConnection().apply {
          connectTimeout = TIMEOUT_MS
          readTimeout = TIMEOUT_MS
        }
        val bytes = connection.getInputStream().use { it.readBytes() }
        ({ options -> BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) })
      }
      is IconSource.File -> ({ options -> BitmapFactory.decodeFile(source.path, options) })
      is IconSource.Data -> {
        val bytes = Base64.decode(source.base64, Base64.DEFAULT)
        ({ options -> BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) })
      }
      is IconSource.Resource -> {
        val resources = context.resources
        val id = resources.getIdentifier(source.name, "drawable", context.packageName)
          .takeIf { it != 0 } ?: resources.getIdentifier(source.name, "raw", context.packageName)
        if (id == 0) return null
        ({ options -> BitmapFactory.decodeResource(resources, id, options.apply { inScaled = false }) })
      }
    }
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    decode(bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    val size = iconPixelSize(bounds.outWidth, bounds.outHeight, icon.width, icon.height, icon.scale, density)
    val options = BitmapFactory.Options().apply {
      inSampleSize = sampleSize(bounds.outWidth, bounds.outHeight, size.first, size.second)
    }
    return decode(options)?.let { it to size }
  }

  private fun scale(bitmap: Bitmap, size: Pair<Int, Int>): Bitmap {
    val (width, height) = size
    if (width == bitmap.width && height == bitmap.height) return bitmap
    return Bitmap.createScaledBitmap(bitmap, width, height, true).also {
      if (it !== bitmap) bitmap.recycle()
    }
  }
}

/** Runs one load per key at a time in [scope]; callers of a key already loading share its result. */
internal class SharedLoads<K, V>(private val scope: CoroutineScope) {
  private val inFlight = HashMap<K, Deferred<V>>()

  val size get() = inFlight.size

  @MainThread
  suspend fun load(key: K, fetch: suspend () -> V): V {
    // Started only once stored: on an immediate dispatcher a fetch that doesn't suspend would run
    // its `finally` inside getOrPut, before the entry exists, and leave it there for good.
    val load = inFlight.getOrPut(key) {
      scope.async(start = CoroutineStart.LAZY) {
        try {
          fetch()
        } finally {
          inFlight.remove(key)
        }
      }
    }
    load.start()
    return load.await()
  }
}
