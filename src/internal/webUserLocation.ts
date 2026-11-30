import type { LatLng } from '../types';

/** The user's location as one AdvancedMarkerElement, apart from the consumer's markers. */
export class WebUserLocationDot {
  private marker: google.maps.marker.AdvancedMarkerElement | null = null;

  constructor(private readonly map: google.maps.Map) {}

  show(position: LatLng) {
    if (!this.marker) {
      this.marker = new google.maps.marker.AdvancedMarkerElement({ map: this.map });
      this.marker.gmpClickable = false;
      this.marker.zIndex = 0;
      this.marker.content = dot();
    }
    this.marker.position = { lat: position.latitude, lng: position.longitude };
  }

  hide() {
    if (this.marker) this.marker.map = null;
    this.marker = null;
  }
}

function dot(): HTMLElement {
  const element = document.createElement('div');
  const s = element.style;
  s.width = '16px';
  s.height = '16px';
  s.boxSizing = 'border-box';
  s.borderRadius = '50%';
  s.backgroundColor = '#4285F4';
  s.border = '2px solid white';
  s.boxShadow = '0 1px 4px rgba(0,0,0,0.3)';
  // Content is anchored at its bottom centre; move the circle's centre onto the coordinate.
  s.transform = 'translateY(8px)';
  return element;
}
