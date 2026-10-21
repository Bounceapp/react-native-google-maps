package com.usebounce.googlemaps

import java.security.MessageDigest

/**
 * What an icon is: its source and requested size. A `data:` URI goes in as a digest, so a
 * several-KB image isn't copied into every key.
 */
internal fun iconKey(uri: String, width: Double, height: Double, scale: Double): String {
  val source = if (uri.startsWith("data:")) "data:${sha1(uri)}" else uri
  return "$source|$width|$height|$scale"
}

/** The cache key: the same icon decodes to different bitmaps on screens of different density. */
internal fun iconCacheKey(key: String, density: Float) = "$key@$density"

private fun sha1(text: String): String =
  MessageDigest.getInstance("SHA-1").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }
