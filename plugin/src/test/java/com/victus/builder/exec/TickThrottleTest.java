package com.victus.builder.exec;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class TickThrottleTest {

    @Test
    void speedsUpWhenComfortablyUnderBudget() {
        TickThrottle t = new TickThrottle(TickThrottle.Settings.defaults());
        int before = t.recommendedBudget();
        // fast ticks (2 ms) with real work
        for (int i = 0; i < 5; i++) {
            t.recordTick(2.0, before);
        }
        assertTrue(t.recommendedBudget() > before, "should raise the budget when running fast");
        assertFalse(t.throttled());
    }

    @Test
    void slowsDownWhenOverBudget() {
        TickThrottle t = new TickThrottle(TickThrottle.Settings.defaults());
        int budget = t.recommendedBudget();
        // 100 ms ticks are 4x the 25 ms target
        for (int i = 0; i < 5; i++) {
            t.recordTick(100.0, budget);
        }
        assertTrue(t.recommendedBudget() < budget, "should lower the budget when over budget");
    }

    @Test
    void neverCrossesHardLimits() {
        TickThrottle t = new TickThrottle(new TickThrottle.Settings(400, 100, 800, 25.0, 0.5));
        for (int i = 0; i < 100; i++) {
            t.recordTick(0.1, 100);
        }
        assertEquals(800, t.recommendedBudget());
        for (int i = 0; i < 100; i++) {
            t.recordTick(500.0, 800);
        }
        assertEquals(100, t.recommendedBudget());
    }

    @Test
    void reportsLoadPercentAndThrottleState() {
        TickThrottle t = new TickThrottle(new TickThrottle.Settings(400, 100, 800, 25.0, 0.5));
        t.recordTick(25.0, 100);
        assertEquals(50.0, t.loadPercent(), 0.001);
        for (int i = 0; i < 10; i++) {
            t.recordTick(60.0, 100);
        }
        assertEquals(100.0, t.loadPercent(), 0.001);
        assertTrue(t.throttled());
    }
}
