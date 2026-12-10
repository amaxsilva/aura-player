package com.amaxsilva.aura.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;

import org.junit.Test;

/** Detecção de formato pela URL e mapeamento de erros do player nativo. */
public class PlayerFormatTest {

    @Test
    public void detectsFormatsFromXtreamUrls() {
        assertEquals(MimeTypes.APPLICATION_M3U8,
                MainActivity.mimeForUrl("http://servidor:8080/live/u/p/123.m3u8"));
        assertEquals(MimeTypes.VIDEO_MP2T,
                MainActivity.mimeForUrl("http://servidor:8080/live/u/p/123.ts"));
        assertEquals(MimeTypes.VIDEO_MP4,
                MainActivity.mimeForUrl("http://servidor:8080/movie/u/p/9.mp4"));
        assertEquals(MimeTypes.VIDEO_MATROSKA,
                MainActivity.mimeForUrl("http://servidor:8080/movie/u/p/9.mkv?token=x"));
        assertEquals(MimeTypes.APPLICATION_MPD,
                MainActivity.mimeForUrl("https://cdn.exemplo/manifest.mpd"));
        assertNull(MainActivity.mimeForUrl("http://servidor:8080/live/u/p/123"));
        assertNull(MainActivity.mimeForUrl(null));
    }

    @Test
    public void mapsErrorsToWebCodes() {
        assertEquals(2, MainActivity.mapErrorCode(
                PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED));
        assertEquals(3, MainActivity.mapErrorCode(
                PlaybackException.ERROR_CODE_DECODER_INIT_FAILED));
        assertEquals(4, MainActivity.mapErrorCode(
                PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED));
    }
}
