package com.usebounce.googlemaps

import org.junit.Assert.assertEquals
import org.junit.Test

class IconSourceTest {
  @Test fun `remote URLs`() {
    assertEquals(IconSource.Remote("https://cdn.example.com/pin.webp"), iconSource("https://cdn.example.com/pin.webp"))
    assertEquals(IconSource.Remote("http://10.0.2.2:8081/assets/pin.png"), iconSource("http://10.0.2.2:8081/assets/pin.png"))
  }

  @Test fun `file URIs, as an over-the-air update serves its assets`() {
    assertEquals(
      IconSource.File("/data/user/0/app/files/.expo-internal/abc 1.webp"),
      iconSource("file:///data/user/0/app/files/.expo-internal/abc%201.webp"),
    )
  }

  @Test fun `absolute paths`() {
    assertEquals(IconSource.File("/sdcard/pin.png"), iconSource("/sdcard/pin.png"))
  }

  @Test fun `data URIs keep only the payload`() {
    assertEquals(IconSource.Data("iVBORw0KGgo="), iconSource("data:image/png;base64,iVBORw0KGgo="))
  }

  @Test fun `anything else is a bundled resource, as release builds name require()d images`() {
    assertEquals(IconSource.Resource("assets_pins_blue"), iconSource("assets_pins_blue"))
  }
}
