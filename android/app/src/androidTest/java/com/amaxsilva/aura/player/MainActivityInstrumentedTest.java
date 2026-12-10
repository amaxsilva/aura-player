package com.amaxsilva.aura.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;

import android.app.Instrumentation;
import android.content.Intent;

import androidx.media3.common.MimeTypes;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Test;

/**
 * Teste instrumentado (aparelho/emulador): a Activity abre, a interface web
 * carrega e a detecção de formato do player nativo responde. Reprodução
 * real de amostras deve ser validada no aparelho (codecs variam).
 */
public class MainActivityInstrumentedTest {

    @Test
    public void activityLaunches() {
        Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
        Intent intent = new Intent(instrumentation.getTargetContext(), MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        MainActivity activity = (MainActivity) instrumentation.startActivitySync(intent);
        assertNotNull(activity);
        activity.finish();
    }

    @Test
    public void formatDetection() {
        assertEquals(MimeTypes.VIDEO_MP2T,
                MainActivity.mimeForUrl("http://servidor/live/u/p/1.ts"));
        assertEquals(MimeTypes.APPLICATION_M3U8,
                MainActivity.mimeForUrl("http://servidor/live/u/p/1.m3u8"));
    }
}
