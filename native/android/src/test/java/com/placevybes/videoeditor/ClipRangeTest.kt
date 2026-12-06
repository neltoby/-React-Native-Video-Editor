package com.placevybes.videoeditor

import org.junit.Assert.assertThrows
import org.junit.Test

class ClipRangeTest {
  @Test fun allowsMillisecondRangeWithinTheSource() = ClipRange(125, 1875).requireWithin(2000)

  @Test fun rejectsRangesOutsideTheSourceOrWithNoDuration() {
    for (range in listOf(ClipRange(-1, 100), ClipRange(100, 100), ClipRange(0, 2001))) {
      assertThrows(IllegalArgumentException::class.java) { range.requireWithin(2000) }
    }
  }
}
