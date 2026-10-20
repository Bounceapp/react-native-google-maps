package com.usebounce.googlemaps

import android.content.ComponentCallbacks2
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import android.util.Log
import android.util.LruCache
import androidx.annotation.MainThread
import com.google.android.gms.maps.model.BitmapDescriptor
import com.google.android.gms.maps.model.BitmapDescriptorFactory
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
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

  /** A loaded icon: the descriptor markers share, and its size in pixels, which hit testing needs. */
  class Icon(val descriptor: BitmapDescriptor, val width: Int, val height: Int, internal val bytes: Int)

  // Sized in bytes, so a few large icons can't crowd out memory the way 64 of any size could.
  private val cache = object : LruCache<String, Icon>((Runtime.getRuntime().maxMemory() / 16).toInt()) {
    override fun sizeOf(key: String, value: Icon) = value.bytes
  }
  private val inFlight = HashMap<String, Deferred<Icon?>>()
  // The loader's own scope: a load several maps wait for must not end when one of them goes.
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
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
    val load = inFlight.getOrPut(cacheKey) {
      scope.async {
        try {
          fetch(appContext, icon, density)?.also { cache.put(cacheKey, it) }
        } finally {
          inFlight.remove(cacheKey)
        }
      }
    }
    return load.await()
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
    val remote = icon.uri.startsWith("http://") || icon.uri.startsWith("https://")
    val decoded = withContext(if (remote) network else Dispatchers.IO) { decode(context, icon) }
    val bitmap = decoded?.let { withContext(Dispatchers.Default) { scale(it, icon, density) } }
    // BitmapDescriptorFactory needs the Maps SDK initialised, which it is: loads only start once a
    // map is ready.
    bitmap?.let { Icon(BitmapDescriptorFactory.fromBitmap(it), it.width, it.height, it.allocationByteCount) }
  } catch (e: CancellationException) {
    throw e
  } catch (e: Throwable) {
    // OutOfMemoryError included: one oversized icon must not take the app down.
    Log.w(TAG, "Couldn't load marker icon ${icon.uri.take(100)}", e)
    null
  }

  private fun decode(context: Context, icon: IconRecord): Bitmap? {
    val uri = icon.uri
    return when {
      uri.startsWith("http://") || uri.startsWith("https://") -> {
        // Without timeouts a stalled server would hold a loader thread, and every marker waiting
        // on this icon stays hidden, for good.
        val connection = URL(uri).openConnection().apply {
          connectTimeout = TIMEOUT_MS
          readTimeout = TIMEOUT_MS
        }
        connection.getInputStream().use(BitmapFactory::decodeStream)
      }
      uri.startsWith("file://") -> BitmapFactory.decodeFile(Uri.parse(uri).path)
      uri.startsWith("/") -> BitmapFactory.decodeFile(uri)
      uri.startsWith("data:") -> {
        val bytes = Base64.decode(uri.substringAfter(","), Base64.DEFAULT)
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
      }
      // Release builds bundle require()d images as resources named after their path.
      else -> {
        val resources = context.resources
        val id = resources.getIdentifier(uri, "drawable", context.packageName)
          .takeIf { it != 0 } ?: resources.getIdentifier(uri, "raw", context.packageName)
        if (id == 0) null
        else BitmapFactory.decodeResource(resources, id, BitmapFactory.Options().apply { inScaled = false })
      }
    }
  }

  private fun scale(bitmap: Bitmap, icon: IconRecord, density: Float): Bitmap {
    val (width, height) = iconPixelSize(bitmap.width, bitmap.height, icon.width, icon.height, icon.scale, density)
    if (width == bitmap.width && height == bitmap.height) return bitmap
    return Bitmap.createScaledBitmap(bitmap, width, height, true).also {
      if (it !== bitmap) bitmap.recycle()
    }
  }
}
