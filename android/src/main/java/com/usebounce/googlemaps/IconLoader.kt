package com.usebounce.googlemaps

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.Log
import android.util.LruCache
import androidx.annotation.MainThread
import com.google.android.gms.maps.model.BitmapDescriptor
import com.google.android.gms.maps.model.BitmapDescriptorFactory
import java.net.URL
import java.util.concurrent.Executors

/**
 * Loads marker icons once per (uri, size) for the whole process and shares the resulting
 * descriptor between markers and maps. Hundreds of pins with a few icon variants decode a
 * few bitmaps.
 */
object IconLoader {
  private const val TAG = "RNGoogleMaps"
  private const val TIMEOUT_MS = 15_000

  /** A loaded icon with its pixel size, which hit testing needs. */
  private class Entry(val descriptor: BitmapDescriptor, val width: Int, val height: Int)

  private val cache = LruCache<String, Entry>(64)
  private val waiting = HashMap<String, MutableList<(BitmapDescriptor?) -> Unit>>()
  private val executor = Executors.newFixedThreadPool(2)
  private val main = Handler(Looper.getMainLooper())

  fun key(icon: IconRecord): String = "${icon.uri}|${icon.width}|${icon.height}|${icon.scale}"

  @MainThread
  fun cached(icon: IconRecord): BitmapDescriptor? = cache.get(key(icon))?.descriptor

  @MainThread
  fun size(icon: IconRecord): Pair<Int, Int>? = cache.get(key(icon))?.let { it.width to it.height }

  /** Calls [callback] on the main thread with the descriptor, or null if the image can't be loaded. */
  @MainThread
  fun load(context: Context, icon: IconRecord, callback: (BitmapDescriptor?) -> Unit) {
    val key = key(icon)
    cache.get(key)?.let { return callback(it.descriptor) }

    waiting[key]?.let { it.add(callback); return }
    waiting[key] = mutableListOf(callback)

    val appContext = context.applicationContext
    executor.execute {
      val bitmap = try {
        decode(appContext, icon)?.let { scale(it, icon, appContext.resources.displayMetrics.density) }
      } catch (e: Exception) {
        Log.w(TAG, "Couldn't load marker icon ${icon.uri}", e)
        null
      }
      main.post {
        // BitmapDescriptorFactory has to be called after the Maps SDK is initialised, which is
        // guaranteed here: loads only start once a map is ready.
        val descriptor = bitmap?.let(BitmapDescriptorFactory::fromBitmap)
        if (descriptor != null) cache.put(key, Entry(descriptor, bitmap.width, bitmap.height))
        waiting.remove(key)?.forEach { it(descriptor) }
      }
    }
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
