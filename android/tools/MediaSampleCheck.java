import androidx.media3.common.util.UnstableApi;
import androidx.media3.extractor.mkv.MatroskaExtractor;
import androidx.media3.extractor.mp4.Mp4Extractor;
import androidx.media3.extractor.ts.TsExtractor;
import androidx.media3.extractor.Extractor;
import androidx.media3.extractor.ExtractorInput;
import androidx.media3.extractor.PositionHolder;
import androidx.media3.exoplayer.hls.playlist.HlsPlaylist;
import androidx.media3.exoplayer.hls.playlist.HlsPlaylistParser;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import android.net.Uri;
import java.nio.file.Files;

/**
 * Verifica, na JVM, que os parsers do Media3 reconhecem as amostras locais
 * (TS/MP4/MKV/HEVC via sniff dos extratores; HLS via parser de playlist).
 * Decodificação de codec depende do aparelho e não é provada aqui.
 * Uso: java MediaSampleCheck <pasta-das-amostras>
 */
@UnstableApi
public class MediaSampleCheck {

    static class BytesInput implements ExtractorInput {
        private final byte[] data;
        private int pos;
        private int peekPos;
        BytesInput(byte[] data) { this.data = data; }
        public int read(byte[] target, int offset, int length) {
            if (pos >= data.length) return -1;
            int n = Math.min(length, data.length - pos);
            System.arraycopy(data, pos, target, offset, n);
            pos += n;
            return n;
        }
        public boolean readFully(byte[] target, int offset, int length, boolean allowEndOfInput)
                throws IOException {
            int read = 0;
            while (read < length) {
                int n = read(target, offset + read, length - read);
                if (n < 0) {
                    if (allowEndOfInput && read == 0) return false;
                    throw new IOException("EOF");
                }
                read += n;
            }
            return true;
        }
        public void readFully(byte[] target, int offset, int length) throws IOException {
            readFully(target, offset, length, false);
        }
        public int skip(int length) {
            int n = Math.min(length, data.length - pos);
            pos += n;
            return n;
        }
        public boolean skipFully(int length, boolean allowEndOfInput) throws IOException {
            int skipped = skip(length);
            if (skipped < length) {
                if (allowEndOfInput && skipped == 0) return false;
                throw new IOException("EOF");
            }
            return true;
        }
        public void skipFully(int length) throws IOException { skipFully(length, false); }
        public boolean peekFully(byte[] target, int offset, int length, boolean allowEndOfInput)
                throws IOException {
            if (peekPos + length > data.length) {
                if (allowEndOfInput && peekPos >= data.length) return false;
                throw new IOException("EOF");
            }
            System.arraycopy(data, peekPos, target, offset, length);
            peekPos += length;
            return true;
        }
        public void peekFully(byte[] target, int offset, int length) throws IOException {
            peekFully(target, offset, length, false);
        }
        public int peek(byte[] target, int offset, int length) throws IOException {
            if (peekPos >= data.length) return -1;
            int n = Math.min(length, data.length - peekPos);
            System.arraycopy(data, peekPos, target, offset, n);
            peekPos += n;
            return n;
        }
        public boolean advancePeekPosition(int length, boolean allowEndOfInput) throws IOException {
            if (peekPos + length > data.length) {
                if (allowEndOfInput && peekPos >= data.length) return false;
                throw new IOException("EOF");
            }
            peekPos += length;
            return true;
        }
        public void advancePeekPosition(int length) throws IOException { advancePeekPosition(length, false); }
        public void resetPeekPosition() { peekPos = pos; }
        public long getPeekPosition() { return peekPos; }
        public long getPosition() { return pos; }
        public long getLength() { return data.length; }
        public <E extends Throwable> void setRetryPosition(long position, E e) throws E { throw e; }
    }

    public static void main(String[] args) throws Exception {
        File dir = new File(args.length > 0 ? args[0] : "samples");
        String[][] cases = {
                {"sample.ts", "TsExtractor"},
                {"sample.mp4", "Mp4Extractor"},
                {"sample.mkv", "MatroskaExtractor"},
                {"sample-hevc.mp4", "Mp4Extractor"},
        };
        int failures = 0;
        for (String[] c : cases) {
            File f = new File(dir, c[0]);
            byte[] data = Files.readAllBytes(f.toPath());
            String found = null;
            for (Extractor ex : new Extractor[]{new TsExtractor(), new Mp4Extractor(), new MatroskaExtractor()}) {
                try {
                    if (ex.sniff(new BytesInput(data))) {
                        found = ex.getClass().getSimpleName();
                        break;
                    }
                } catch (Exception e) { System.out.println("  sniff " + ex.getClass().getSimpleName() + ": " + e); }
            }
            boolean ok = c[1].equals(found);
            System.out.println((ok ? "OK   " : "FALHA") + " " + c[0] + " -> " + found
                    + " (esperado " + c[1] + ", " + data.length + " bytes)");
            if (!ok) failures++;
        }
        File playlist = new File(dir, "sample.m3u8");
        try (InputStream in = new ByteArrayInputStream(Files.readAllBytes(playlist.toPath()))) {
            HlsPlaylist parsed = new HlsPlaylistParser().parse(Uri.parse("sample.m3u8"), in);
            System.out.println("OK    sample.m3u8 -> " + parsed.getClass().getSimpleName());
        } catch (Exception e) {
            System.out.println("FALHA sample.m3u8 -> " + e);
            failures++;
        }
        if (failures > 0) System.exit(1);
        System.out.println("Todas as amostras reconhecidas pelos parsers do Media3.");
    }
}
