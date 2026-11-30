package com.usebounce.googlemaps

import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.records.Required
import expo.modules.kotlin.types.Enumerable
import expo.modules.kotlin.types.OptimizedRecord

// Defaults live in src/internal/wire.ts, which always sends every field. The initialisers here only
// let Expo build a record before filling it in. Fields without a sensible default are @Required,
// so a missing one fails the call instead of putting a marker at 0,0.

/** An unknown value fails the prop with a conversion error instead of showing a normal map. */
enum class MapType(val value: String) : Enumerable {
  NORMAL("normal"),
  SATELLITE("satellite"),
  HYBRID("hybrid"),
  TERRAIN("terrain"),
}

@OptimizedRecord
class LatLngRecord : Record {
  @Field @Required var latitude: Double = 0.0
  @Field @Required var longitude: Double = 0.0
}

/** Every field is optional so the same record serves `initialCamera` and partial `animateCamera` calls. */
@OptimizedRecord
class CameraRecord : Record {
  @Field var center: LatLngRecord? = null
  @Field var zoom: Double? = null
  @Field var bearing: Double? = null
  @Field var tilt: Double? = null
}

@OptimizedRecord
class InsetsRecord : Record {
  @Field var top: Double = 0.0
  @Field var right: Double = 0.0
  @Field var bottom: Double = 0.0
  @Field var left: Double = 0.0
}

@OptimizedRecord
class IconRecord : Record {
  @Field var uri: String = ""
  @Field var width: Double = 0.0
  @Field var height: Double = 0.0
  @Field var scale: Double = 1.0
}

enum class AppearAnimation(val value: String) : Enumerable {
  NONE("none"),
  POP("pop"),
  FADE("fade"),
}

enum class DisappearAnimation(val value: String) : Enumerable {
  NONE("none"),
  FADE("fade"),
}

enum class ViewNodeType(val value: String) : Enumerable {
  VIEW("view"),
  TEXT("text"),
  IMAGE("image"),
}

enum class FlexDirection(val value: String) : Enumerable {
  ROW("row"),
  COLUMN("column"),
}

/** One node of a marker's iconView, as src/internal/wire.ts's WireViewNode: a flat pre-order list. */
@OptimizedRecord
class MarkerViewNodeRecord : Record {
  @Field var type: ViewNodeType = ViewNodeType.VIEW
  @Field var childCount: Int = 0
  @Field var width: Double = -1.0
  @Field var height: Double = -1.0
  @Field var flexDirection: FlexDirection = FlexDirection.COLUMN
  @Field var gap: Double = 0.0
  @Field var paddingTop: Double = 0.0
  @Field var paddingRight: Double = 0.0
  @Field var paddingBottom: Double = 0.0
  @Field var paddingLeft: Double = 0.0
  /** ARGB, as Doubles like [PolylineRecord.color]. */
  @Field var backgroundColor: Double = 0.0
  @Field var borderRadius: Double = 0.0
  @Field var borderWidth: Double = 0.0
  @Field var borderColor: Double = 0.0
  @Field var shadowColor: Double = 0.0
  @Field var shadowOpacity: Double = 0.0
  @Field var shadowRadius: Double = 0.0
  @Field var shadowOffsetX: Double = 0.0
  @Field var shadowOffsetY: Double = 0.0
  @Field var text: String = ""
  @Field var fontSize: Double = 14.0
  @Field var fontFamily: String? = null
  @Field var fontWeight: Double = 0.0
  @Field var letterSpacing: Double = 0.0
  @Field var lineHeight: Double = -1.0
  @Field var color: Double = 0.0
  @Field var image: IconRecord? = null

  /** Everything that changes the drawing, so equal trees share one bitmap. */
  fun key(): String =
    "${type.value},$childCount,$width,$height,${flexDirection.value},$gap,$paddingTop,$paddingRight," +
      "$paddingBottom,$paddingLeft,$backgroundColor,$borderRadius,$borderWidth,$borderColor,$shadowColor," +
      "$shadowOpacity,$shadowRadius,$shadowOffsetX,$shadowOffsetY,${text.length}:$text,$fontSize," +
      "${fontFamily ?: ""},$fontWeight,$letterSpacing,$lineHeight,$color,${image?.let(IconLoader::key) ?: ""}"
}

@OptimizedRecord
class MarkerRecord : Record {
  @Field @Required var id: String = ""
  @Field @Required var latitude: Double = 0.0
  @Field @Required var longitude: Double = 0.0
  @Field var icon: IconRecord? = null
  @Field var iconView: List<MarkerViewNodeRecord> = emptyList()
  @Field var appearAnimation: AppearAnimation = AppearAnimation.NONE
  @Field var disappearAnimation: DisappearAnimation = DisappearAnimation.NONE
  @Field var anchorX: Double = 0.5
  @Field var anchorY: Double = 1.0
  @Field var zIndex: Double = 0.0
  @Field var opacity: Double = 1.0
  @Field var rotation: Double = 0.0
  @Field var flat: Boolean = false
  @Field var tappable: Boolean = true
  @Field var accessibilityLabel: String? = null
  // Web only: classic markers have no collision behaviour.
  @Field var collisionBehavior: String? = null

  /** What the marker looks like, its iconView or its icon; null for the SDK's default pin. */
  fun lookKey(): String? =
    if (iconView.isNotEmpty()) "view|" + iconView.joinToString(";") { it.key() } else icon?.let(IconLoader::key)
}

@OptimizedRecord
class PolylineRecord : Record {
  @Field @Required var id: String = ""
  /** Flat `[lat0, lng0, lat1, lng1, …]`. */
  @Field @Required var coordinates: DoubleArray = DoubleArray(0)
  /** ARGB. Doubles because JS numbers above 2^31 don't fit an Int. */
  @Field var color: Double = 0.0
  @Field var width: Double = 4.0
  @Field var dashPattern: DoubleArray = DoubleArray(0)
  @Field var geodesic: Boolean = false
  @Field var zIndex: Double = 0.0
}

@OptimizedRecord
class PolygonRecord : Record {
  @Field @Required var id: String = ""
  /** Flat `[lat0, lng0, lat1, lng1, …]`. */
  @Field @Required var coordinates: DoubleArray = DoubleArray(0)
  /** Each flat like [coordinates]. */
  @Field var holes: List<DoubleArray> = emptyList()
  /** ARGB, as Doubles like [PolylineRecord.color]. */
  @Field var fillColor: Double = 0.0
  @Field var strokeColor: Double = 0.0
  @Field var strokeWidth: Double = 1.0
  @Field var geodesic: Boolean = false
  @Field var zIndex: Double = 0.0
}

@OptimizedRecord
class CircleRecord : Record {
  @Field @Required var id: String = ""
  @Field @Required var latitude: Double = 0.0
  @Field @Required var longitude: Double = 0.0
  /** Metres. */
  @Field @Required var radius: Double = 0.0
  @Field var fillColor: Double = 0.0
  @Field var strokeColor: Double = 0.0
  @Field var strokeWidth: Double = 1.0
  @Field var zIndex: Double = 0.0
}

@OptimizedRecord
class MarkerDiffRecord : Record {
  @Field var upserts: List<MarkerRecord> = emptyList()
  @Field var removes: List<String> = emptyList()
}

@OptimizedRecord
class PolylineDiffRecord : Record {
  @Field var upserts: List<PolylineRecord> = emptyList()
  @Field var removes: List<String> = emptyList()
}

@OptimizedRecord
class PolygonDiffRecord : Record {
  @Field var upserts: List<PolygonRecord> = emptyList()
  @Field var removes: List<String> = emptyList()
}

@OptimizedRecord
class CircleDiffRecord : Record {
  @Field var upserts: List<CircleRecord> = emptyList()
  @Field var removes: List<String> = emptyList()
}
