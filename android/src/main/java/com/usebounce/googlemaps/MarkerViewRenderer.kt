package com.usebounce.googlemaps

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.graphics.RectF
import android.graphics.Typeface
import android.os.Build
import androidx.annotation.MainThread
import com.facebook.react.common.assets.ReactFontManager
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

/**
 * Draws a marker's iconView into one bitmap with a Canvas: no Android views, so nothing is laid
 * out or kept alive per marker. [images] holds each image node's loaded bitmap by node index.
 */
internal object MarkerViewRenderer {
  @MainThread
  fun render(context: Context, nodes: List<MarkerViewNodeRecord>, images: Map<Int, Bitmap>, density: Float): Bitmap? {
    val paints = nodes.map { if (it.type == ViewNodeType.TEXT) textPaint(context, it) else null }
    val frames = layoutMarkerView(nodes.map(::layoutNode)) { i ->
      val paint = paints[i]!!
      val lineHeight = if (nodes[i].lineHeight >= 0) nodes[i].lineHeight else paint.fontSpacing.toDouble()
      ceil(paint.measureText(nodes[i].text).toDouble()) to lineHeight
    }
    val root = frames.firstOrNull() ?: return null
    val width = ceil(root.width * density).toInt()
    val height = ceil(root.height * density).toInt()
    if (width <= 0 || height <= 0) return null

    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    canvas.scale(density, density)
    nodes.forEachIndexed { i, node ->
      val f = frames[i]
      val rect = RectF(f.x.toFloat(), f.y.toFloat(), (f.x + f.width).toFloat(), (f.y + f.height).toFloat())
      when (node.type) {
        ViewNodeType.VIEW -> drawBox(canvas, node, rect)
        ViewNodeType.TEXT -> drawText(canvas, node.text, paints[i]!!, rect)
        ViewNodeType.IMAGE -> images[i]?.let { drawImage(canvas, it, node.color, rect) }
      }
    }
    return bitmap
  }

  private fun layoutNode(node: MarkerViewNodeRecord) = LayoutNode(
    kind = when (node.type) {
      ViewNodeType.VIEW -> LayoutNode.Kind.VIEW
      ViewNodeType.TEXT -> LayoutNode.Kind.TEXT
      ViewNodeType.IMAGE -> LayoutNode.Kind.IMAGE
    },
    childCount = node.childCount,
    width = node.width,
    height = node.height,
    isRow = node.flexDirection == FlexDirection.ROW,
    gap = node.gap,
    paddingTop = node.paddingTop,
    paddingRight = node.paddingRight,
    paddingBottom = node.paddingBottom,
    paddingLeft = node.paddingLeft,
    borderWidth = node.borderWidth,
  )

  private fun drawBox(canvas: Canvas, node: MarkerViewNodeRecord, rect: RectF) {
    val radius = min(node.borderRadius.toFloat(), min(rect.width(), rect.height()) / 2)
    if (node.backgroundColor != 0.0) {
      val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = argb(node.backgroundColor) }
      if (node.shadowOpacity > 0) {
        // React Native's shadowRadius is the blur's standard deviation; Skia blurs a shadow layer's
        // radius r with a deviation of about 0.57735 r. Both go through the canvas's dp scale.
        val blur = max(node.shadowRadius / 0.57735, 0.1).toFloat()
        val shadow = argb(node.shadowColor)
        val alpha = ((shadow ushr 24) * node.shadowOpacity).toInt().coerceIn(0, 255)
        fill.setShadowLayer(
          blur,
          node.shadowOffsetX.toFloat(),
          node.shadowOffsetY.toFloat(),
          (alpha shl 24) or (shadow and 0xffffff),
        )
      }
      canvas.drawRoundRect(rect, radius, radius, fill)
    }
    if (node.borderWidth > 0) {
      val inset = node.borderWidth.toFloat() / 2
      val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = node.borderWidth.toFloat()
        color = argb(node.borderColor)
      }
      val r = max(radius - inset, 0f)
      canvas.drawRoundRect(RectF(rect.left + inset, rect.top + inset, rect.right - inset, rect.bottom - inset), r, r, stroke)
    }
  }

  private fun drawText(canvas: Canvas, text: String, paint: Paint, rect: RectF) {
    // Centred in its line box, as React Native centres a line in a taller lineHeight.
    val metrics = paint.fontMetrics
    val baseline = rect.top + (rect.height() - (metrics.descent - metrics.ascent)) / 2 - metrics.ascent
    canvas.drawText(text, rect.left, baseline, paint)
  }

  private fun drawImage(canvas: Canvas, image: Bitmap, tint: Double, rect: RectF) {
    val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    // SRC_IN keeps the image's alpha and replaces its colour, as React Native's tintColor.
    if (tint != 0.0) paint.colorFilter = PorterDuffColorFilter(argb(tint), PorterDuff.Mode.SRC_IN)
    canvas.drawBitmap(image, null, rect, paint)
  }

  private fun typeface(context: Context, node: MarkerViewNodeRecord): Typeface {
    val weight = node.fontWeight.toInt()
    val family = node.fontFamily
    return when {
      weight == 0 -> family?.let { ReactFontManager.getInstance().getTypeface(it, Typeface.NORMAL, context.assets) }
        ?: Typeface.DEFAULT
      family != null -> ReactFontManager.getInstance().getTypeface(family, weight, false, context.assets)
      // Typeface.create takes a weight from API 28; before it only bold is available.
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.P -> Typeface.create(Typeface.DEFAULT, weight, false)
      else -> Typeface.defaultFromStyle(if (weight >= 600) Typeface.BOLD else Typeface.NORMAL)
    }
  }

  /** In dp, like everything drawn here: the canvas is scaled to the density, and Skia draws the glyphs at it. */
  private fun textPaint(context: Context, node: MarkerViewNodeRecord) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = argb(node.color)
    textSize = node.fontSize.toFloat()
    // Fonts loaded by expo-font, or bundled in assets/fonts, as <Text> finds them.
    typeface = typeface(context, node)
    // Paint takes letter spacing in ems.
    if (node.letterSpacing != 0.0) letterSpacing = (node.letterSpacing / node.fontSize).toFloat()
  }
}
