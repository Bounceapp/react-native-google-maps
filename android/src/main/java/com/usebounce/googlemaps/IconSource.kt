package com.usebounce.googlemaps

import java.net.URI

/** Where an icon's bytes come from, by its URI. */
internal sealed interface IconSource {
  data class Remote(val url: String) : IconSource
  /** A file: `file://` URIs (assets of an over-the-air update) and absolute paths. */
  data class File(val path: String) : IconSource
  data class Data(val base64: String) : IconSource
  /** Release builds bundle require()d images as resources named after their path. */
  data class Resource(val name: String) : IconSource
}

internal fun iconSource(uri: String): IconSource = when {
  uri.startsWith("http://") || uri.startsWith("https://") -> IconSource.Remote(uri)
  // URI decodes escapes such as %20 in the path.
  uri.startsWith("file://") -> IconSource.File(URI(uri).path)
  uri.startsWith("/") -> IconSource.File(uri)
  uri.startsWith("data:") -> IconSource.Data(uri.substringAfter(","))
  else -> IconSource.Resource(uri)
}
