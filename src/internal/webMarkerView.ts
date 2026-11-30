import type { WireViewNode } from './wire';

/**
 * Builds a marker's iconView as DOM elements: flexbox does the layout the native renderers do by
 * hand (children in a line, centred on both axes).
 */
export function viewElement(nodes: WireViewNode[]): HTMLElement {
  let next = 0;
  const build = (): HTMLElement => {
    const node = nodes[next++]!;
    const children = Array.from({ length: node.childCount }, build);
    switch (node.type) {
      case 'view':
        return box(node, children);
      case 'text':
        return text(node);
      case 'image':
        return image(node);
    }
  };
  return build();
}

function box(node: WireViewNode, children: HTMLElement[]): HTMLElement {
  const div = document.createElement('div');
  const s = div.style;
  s.display = 'flex';
  s.flexDirection = node.flexDirection;
  s.alignItems = 'center';
  s.justifyContent = 'center';
  s.boxSizing = 'border-box';
  s.flexShrink = '0';
  if (node.width >= 0) s.width = `${node.width}px`;
  if (node.height >= 0) s.height = `${node.height}px`;
  if (node.gap) s.gap = `${node.gap}px`;
  s.padding = `${node.paddingTop}px ${node.paddingRight}px ${node.paddingBottom}px ${node.paddingLeft}px`;
  if (node.backgroundColor) s.backgroundColor = rgba(node.backgroundColor);
  if (node.borderRadius) s.borderRadius = `${node.borderRadius}px`;
  if (node.borderWidth) s.border = `${node.borderWidth}px solid ${rgba(node.borderColor)}`;
  if (node.shadowOpacity > 0 && node.backgroundColor) {
    // React Native's shadowRadius is the blur's standard deviation; CSS blur is twice that.
    s.boxShadow = `${node.shadowOffsetX}px ${node.shadowOffsetY}px ${node.shadowRadius * 2}px ${rgba(node.shadowColor, node.shadowOpacity)}`;
  }
  div.append(...children);
  return div;
}

function text(node: WireViewNode): HTMLElement {
  const span = document.createElement('span');
  const s = span.style;
  span.textContent = node.text;
  s.whiteSpace = 'nowrap';
  s.flexShrink = '0';
  s.color = rgba(node.color);
  s.fontSize = `${node.fontSize}px`;
  if (node.fontFamily) s.fontFamily = node.fontFamily;
  if (node.fontWeight) s.fontWeight = `${node.fontWeight}`;
  if (node.letterSpacing) s.letterSpacing = `${node.letterSpacing}px`;
  if (node.lineHeight >= 0) s.lineHeight = `${node.lineHeight}px`;
  return span;
}

function image(node: WireViewNode): HTMLElement {
  const uri = node.image?.uri ?? '';
  // A tint paints the image's opaque pixels: the colour, masked by the image.
  if (node.color) {
    const div = document.createElement('div');
    const s = div.style;
    s.width = `${node.width}px`;
    s.height = `${node.height}px`;
    s.flexShrink = '0';
    s.backgroundColor = rgba(node.color);
    s.maskImage = `url("${uri}")`;
    s.maskSize = '100% 100%';
    return div;
  }
  const img = document.createElement('img');
  img.src = uri;
  img.width = node.width;
  img.height = node.height;
  img.draggable = false;
  img.style.flexShrink = '0';
  img.addEventListener('error', () => (img.style.visibility = 'hidden'));
  return img;
}

/** ARGB integer → CSS, with `alpha` multiplying the colour's own. */
function rgba(argb: number, alpha = 1): string {
  const value = argb >>> 0;
  const a = ((value >>> 24) / 255) * alpha;
  return `rgba(${(value >>> 16) & 0xff}, ${(value >>> 8) & 0xff}, ${value & 0xff}, ${+a.toFixed(3)})`;
}
