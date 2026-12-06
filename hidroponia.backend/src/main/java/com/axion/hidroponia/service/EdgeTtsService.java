package com.axion.hidroponia.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.net.http.WebSocketHandshakeException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

@Service
public class EdgeTtsService {

    private static final String TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
    private static final String CHROMIUM_FULL_VERSION = "143.0.3650.75";
    private static final String SEC_MS_GEC_VERSION = "2-" + CHROMIUM_FULL_VERSION;
    private static final String BASE_WSS_URL =
            "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1";
    private static final String ORIGIN = "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold";
    private static final String USER_AGENT =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0";
    private static final long WIN_EPOCH_OFFSET_SECONDS = 11644473600L;

    // Constantes Sec-MS-GEC v2 (compatibles con Edge Read Aloud)
    private static final int[] SHA256_INITIAL = {
            0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A,
            0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19
    };
    private static final int[] SHA256_STATE = {
            0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A,
            0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2
    };
    private static final int[] SHA256_SCHEDULE = {
            0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA,
            0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6,
            0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33,
            0xD258B060, 0x72766564
    };
    private static final int[] SHA256_ROUND_CONSTANTS = {
            0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5,
            0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
            0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3,
            0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
            0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC,
            0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
            0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7,
            0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
            0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13,
            0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
            0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3,
            0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
            0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5,
            0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
            0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208,
            0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2
    };
    private static final int SHA256_ADJUSTMENT = 0xC9DC06A7;
    private static final int[] SHA256_BLOCK_CONSTANTS = crearBlockConstants();
    private static final int SHA256_SIGMA0_ADJUSTMENT = 0x059C0B80;
    private static final int SHA256_SIGMA1_ADJUSTMENT = 0x000B92C0;

    private static final int[][] CS64_COEFFICIENTS = {
            {0xE82E91B1, 0xB32700D0},
            {0x44DE24C6, 0x88DFF51D},
            {0x3BEB65BC, 0x29514038},
            {0xC89C5933, 0xB328CBDF},
            {0x8D1EC211, 0xD405B4D5},
            {0x314EF5D5, 0x26E55F3C},
            {0xE92491B1, 0x607801C6},
            {0xF0A5B9D5, 0x82B2C1FB},
            {0x06064CF3, 0xFA51A3DA},
            {0xDA79FA60, 0x207CC464},
            {0xBED20560, 0x3C3C74F3},
            {0x89F9C9F8, 0xD2D14B61},
            {0x35FA38C6, 0xBB04A2C1},
            {0xCB49E3C6, 0xC5626167}
    };
    private static final int CS64_FACTOR = 0x82893933;
    private static final int CS64_ADJUSTMENT0 = 0xF2F90B1A;
    private static final int CS64_ADJUSTMENT1 = 0x0B1A0000;

    private final HttpClient httpClient;
    private final SecureRandom secureRandom = new SecureRandom();
    private final AtomicLong clockSkewSeconds = new AtomicLong(0L);
    private final String defaultVoice;
    private final String defaultRate;

    public EdgeTtsService(
            @Value("${axion.tts.voice:es-PE-CamilaNeural}") String defaultVoice,
            @Value("${axion.tts.rate:+4%}") String defaultRate) {
        this.defaultVoice = (defaultVoice != null && !defaultVoice.isBlank())
                ? defaultVoice.trim()
                : "es-PE-CamilaNeural";
        this.defaultRate = (defaultRate != null && !defaultRate.isBlank())
                ? defaultRate.trim()
                : "+4%";
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
    }

    private static int[] crearBlockConstants() {
        int[] copy = SHA256_ROUND_CONSTANTS.clone();
        copy[14] = SHA256_ADJUSTMENT;
        return copy;
    }

    public String getDefaultVoice() {
        return defaultVoice;
    }

    public byte[] sintetizarMp3(String textoRaw, String vozOpcional) {
        String texto = textoRaw != null ? textoRaw.trim() : "";
        if (texto.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "No se recibió texto para sintetizar.");
        }
        if (texto.length() > 900) {
            texto = texto.substring(0, 900);
        }
        String voz = (vozOpcional != null && !vozOpcional.isBlank()) ? vozOpcional.trim() : defaultVoice;

        try {
            return ejecutarSintesis(texto, voz);
        } catch (ClockSkewRetryException retry) {
            try {
                return ejecutarSintesis(texto, voz);
            } catch (Exception e) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                        "No se pudo sintetizar audio neuronal (Edge TTS): " + e.getMessage());
            }
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "No se pudo sintetizar audio neuronal (Edge TTS): " + e.getMessage());
        }
    }

    private byte[] ejecutarSintesis(String texto, String voz) throws Exception {
        String connectionId = UUID.randomUUID().toString().replace("-", "");
        String gec = generarSecMsGecV2();
        String muid = generarMuid();
        String url = BASE_WSS_URL
                + "?TrustedClientToken=" + TRUSTED_CLIENT_TOKEN
                + "&ConnectionId=" + connectionId
                + "&Sec-MS-GEC=" + gec
                + "&Sec-MS-GEC-Version=" + SEC_MS_GEC_VERSION;

        ByteArrayOutputStream audioOut = new ByteArrayOutputStream(32768);
        CompletableFuture<byte[]> doneFuture = new CompletableFuture<>();

        WebSocket.Listener listener = new WebSocket.Listener() {
            private final ByteArrayOutputStream binaryFrameBuf = new ByteArrayOutputStream();
            private final StringBuilder textFrameBuf = new StringBuilder();

            @Override
            public void onOpen(WebSocket webSocket) {
                webSocket.request(1);
            }

            @Override
            public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
                textFrameBuf.append(data);
                if (last) {
                    String msg = textFrameBuf.toString();
                    textFrameBuf.setLength(0);
                    if (msg.contains("Path:turn.end")) {
                        doneFuture.complete(audioOut.toByteArray());
                        webSocket.sendClose(WebSocket.NORMAL_CLOSURE, "done");
                    }
                }
                webSocket.request(1);
                return null;
            }

            @Override
            public CompletionStage<?> onBinary(WebSocket webSocket, ByteBuffer data, boolean last) {
                byte[] chunk = new byte[data.remaining()];
                data.get(chunk);
                binaryFrameBuf.write(chunk, 0, chunk.length);
                if (last) {
                    byte[] fullMsg = binaryFrameBuf.toByteArray();
                    binaryFrameBuf.reset();
                    procesarMensajeBinario(fullMsg, audioOut);
                }
                webSocket.request(1);
                return null;
            }

            @Override
            public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
                if (!doneFuture.isDone()) {
                    if (audioOut.size() > 0) {
                        doneFuture.complete(audioOut.toByteArray());
                    } else {
                        doneFuture.completeExceptionally(new IllegalStateException("Conexión cerrada sin audio."));
                    }
                }
                return null;
            }

            @Override
            public void onError(WebSocket webSocket, Throwable error) {
                if (!doneFuture.isDone()) {
                    doneFuture.completeExceptionally(error);
                }
            }
        };

        WebSocket ws;
        try {
            ws = httpClient.newWebSocketBuilder()
                    .connectTimeout(Duration.ofSeconds(10))
                    .header("Pragma", "no-cache")
                    .header("Cache-Control", "no-cache")
                    .header("Origin", ORIGIN)
                    .header("User-Agent", USER_AGENT)
                    .header("Accept-Language", "en-US,en;q=0.9")
                    .header("Cookie", "muid=" + muid + ";")
                    .buildAsync(URI.create(url), listener)
                    .get(12, TimeUnit.SECONDS);
        } catch (ExecutionException ex) {
            if (ex.getCause() instanceof WebSocketHandshakeException wse) {
                var resp = wse.getResponse();
                if (resp != null && resp.statusCode() == 403) {
                    String serverDate = resp.headers().firstValue("date").orElse(null);
                    if (serverDate != null && actualizarClockSkew(serverDate)) {
                        throw new ClockSkewRetryException();
                    }
                }
                throw new IllegalStateException("Handshake rechazado (HTTP "
                        + (resp != null ? resp.statusCode() : "desconocido") + ")");
            }
            throw ex;
        }

        try {
            String timestamp = formatearTimestampJs();
            String configMsg = "X-Timestamp:" + timestamp + "\r\n"
                    + "Content-Type:application/json; charset=utf-8\r\n"
                    + "Path:speech.config\r\n\r\n"
                    + "{\"context\":{\"synthesis\":{\"audio\":{\"metadataoptions\":{"
                    + "\"sentenceBoundaryEnabled\":\"false\",\"wordBoundaryEnabled\":\"false\""
                    + "},\"outputFormat\":\"audio-24khz-48kbitrate-mono-mp3\"}}}}\r\n";

            String requestId = UUID.randomUUID().toString().replace("-", "");
            String ssml = "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='es-PE'>"
                    + "<voice name='" + escaparXml(voz) + "'>"
                    + "<prosody pitch='+0Hz' rate='" + escaparXml(defaultRate) + "' volume='+0%'>"
                    + escaparXml(texto)
                    + "</prosody></voice></speak>";

            String ssmlMsg = "X-RequestId:" + requestId + "\r\n"
                    + "Content-Type:application/ssml+xml\r\n"
                    + "X-Timestamp:" + timestamp + "Z\r\n"
                    + "Path:ssml\r\n\r\n"
                    + ssml;

            ws.sendText(configMsg, true).get(5, TimeUnit.SECONDS);
            ws.sendText(ssmlMsg, true).get(5, TimeUnit.SECONDS);

            byte[] audio = doneFuture.get(20, TimeUnit.SECONDS);
            if (audio == null || audio.length == 0) {
                throw new IllegalStateException("Edge TTS devolvió audio vacío.");
            }
            return audio;
        } finally {
            try {
                ws.abort();
            } catch (Exception ignored) {}
        }
    }

    private void procesarMensajeBinario(byte[] fullMsg, ByteArrayOutputStream audioOut) {
        if (fullMsg.length < 2) return;
        int headerLen = ((fullMsg[0] & 0xFF) << 8) | (fullMsg[1] & 0xFF);
        int audioStart = 2 + headerLen;
        if (audioStart >= fullMsg.length) return;
        String header = new String(fullMsg, 2, headerLen, StandardCharsets.UTF_8);
        if (header.contains("Path:audio")) {
            audioOut.write(fullMsg, audioStart, fullMsg.length - audioStart);
        }
    }

    // =========================================================================
    // Generación de Token Sec-MS-GEC v2 (CS64 + SHA-256 personalizado)
    // =========================================================================

    private String generarSecMsGecV2() {
        long nowSec = Instant.now().getEpochSecond() + clockSkewSeconds.get();
        long winSecs = nowSec + WIN_EPOCH_OFFSET_SECONDS;
        winSecs -= (winSecs % 300L);
        long ticks100ns = winSecs * 10_000_000L;
        byte[] data = (ticks100ns + TRUSTED_CLIENT_TOKEN).getBytes(StandardCharsets.US_ASCII);

        byte[] digest = sha256DigestV2(data);
        int[] cs64Words = cs64Digest(data, digest);
        byte[] cs64Bytes = ByteBuffer.allocate(8)
                .order(ByteOrder.LITTLE_ENDIAN)
                .putInt(cs64Words[0])
                .putInt(cs64Words[1])
                .array();

        HexFormat hex = HexFormat.of().withUpperCase();
        return hex.formatHex(cs64Bytes) + "-" + hex.formatHex(digest);
    }

    private static int sigma0(int x) {
        return Integer.rotateRight(x, 7) ^ Integer.rotateRight(x, 18) ^ (x >>> 3);
    }

    private static int sigma1(int x) {
        return Integer.rotateRight(x, 17) ^ Integer.rotateRight(x, 19) ^ (x >>> 10);
    }

    private static int[] sha256Rounds(int[] state, int[] words, int firstRound) {
        int a = state[0], b = state[1], c = state[2], d = state[3];
        int e = state[4], f = state[5], g = state[6], h = state[7];
        int[] constants = (firstRound == 14) ? SHA256_BLOCK_CONSTANTS : SHA256_ROUND_CONSTANTS;
        for (int i = firstRound; i < 64; i++) {
            int s1 = Integer.rotateRight(e, 6) ^ Integer.rotateRight(e, 11) ^ Integer.rotateRight(e, 25);
            int ch = g ^ (e & (f ^ g));
            int t1 = h + s1 + ch + constants[i] + words[i];
            int s0 = Integer.rotateRight(a, 2) ^ Integer.rotateRight(a, 13) ^ Integer.rotateRight(a, 22);
            int maj = (a & b) | (c & (a | b));
            int t2 = s0 + maj;
            h = g;
            g = f;
            f = e;
            e = d + t1;
            d = c;
            c = b;
            b = a;
            a = t1 + t2;
        }
        return new int[]{a, b, c, d, e, f, g, h};
    }

    private static void expandSha256Schedule(int[] words, int firstWord) {
        for (int i = firstWord; i < 64; i++) {
            words[i] = sigma1(words[i - 2]) + words[i - 7] + sigma0(words[i - 15]) + words[i - 16];
        }
    }

    private static int[] sha256InitV2(byte[] data) {
        int[] words = new int[64];
        words[14] = ((data[0] & 0xFF) << 16) | ((data[1] & 0xFF) << 8) | (data[2] & 0xFF);
        words[15] = ((data[3] & 0xFF) << 24) | ((data[4] & 0xFF) << 16) | ((data[5] & 0xFF) << 8) | (data[6] & 0xFF);
        for (int i = 16; i < 30; i++) {
            int val = SHA256_SCHEDULE[i - 16];
            if (i - 2 >= 14) {
                val += (i == 16) ? (sigma1(words[i - 2]) ^ SHA256_SIGMA1_ADJUSTMENT) : sigma1(words[i - 2]);
            }
            if (i - 7 >= 14) {
                val += words[i - 7];
            }
            if (i - 15 >= 14) {
                val += (i == 29) ? (sigma0(words[i - 15]) ^ SHA256_SIGMA0_ADJUSTMENT) : sigma0(words[i - 15]);
            }
            words[i] = val;
        }
        words[30] = sigma1(words[28]) + words[23] + sigma0(words[15]) + words[14]
                + SHA256_ADJUSTMENT - SHA256_ROUND_CONSTANTS[14];
        expandSha256Schedule(words, 31);
        int[] working = sha256Rounds(SHA256_STATE, words, 14);
        int[] res = new int[8];
        for (int i = 0; i < 8; i++) {
            res[i] = SHA256_INITIAL[i] + working[i];
        }
        return res;
    }

    private static byte[] sha256DigestV2(byte[] data) {
        int totalLen = 57 + data.length;
        int remLen = data.length - 7;
        int zeroPad = Math.floorMod(55 - totalLen, 64);
        ByteBuffer padded = ByteBuffer.allocate(remLen + 1 + zeroPad + 8).order(ByteOrder.BIG_ENDIAN);
        padded.put(data, 7, remLen);
        padded.put((byte) 0x80);
        for (int i = 0; i < zeroPad; i++) padded.put((byte) 0);
        padded.putLong((long) totalLen * 8L);
        byte[] buf = padded.array();

        int[] state = sha256InitV2(data);
        ByteBuffer bb = ByteBuffer.wrap(buf).order(ByteOrder.BIG_ENDIAN);
        int[] words = new int[64];
        for (int offset = 0; offset < buf.length; offset += 64) {
            bb.position(offset);
            for (int i = 0; i < 16; i++) words[i] = bb.getInt();
            expandSha256Schedule(words, 16);
            int[] working = sha256Rounds(state, words, 0);
            for (int i = 0; i < 8; i++) state[i] += working[i];
        }

        ByteBuffer out = ByteBuffer.allocate(32).order(ByteOrder.BIG_ENDIAN);
        for (int w : state) out.putInt(w);
        return out.array();
    }

    private static int[] wordsLe4Even(byte[] data) {
        int pad = Math.floorMod(-data.length, 4);
        int wordCount = (data.length + pad) / 4;
        if (wordCount % 2 != 0) wordCount++;
        byte[] padded = new byte[wordCount * 4];
        System.arraycopy(data, 0, padded, 0, data.length);
        ByteBuffer bb = ByteBuffer.wrap(padded).order(ByteOrder.LITTLE_ENDIAN);
        int[] words = new int[wordCount];
        for (int i = 0; i < wordCount; i++) {
            words[i] = bb.getInt();
        }
        return words;
    }

    private static int[] cs64Digest(byte[] data, byte[] digest) {
        ByteBuffer dbb = ByteBuffer.wrap(digest).order(ByteOrder.LITTLE_ENDIAN);
        int keyA = dbb.getInt() | 1;
        int keyB = dbb.getInt() | 1;
        int[] factors = {keyA * CS64_FACTOR, keyB * CS64_FACTOR};

        List<Integer> terms = new ArrayList<>(48);
        List<Integer> offsets = new ArrayList<>(48);
        for (int i = 0; i < CS64_COEFFICIENTS.length; i++) {
            terms.add(CS64_COEFFICIENTS[i][0] * factors[i % 2]);
            offsets.add(CS64_COEFFICIENTS[i][1]);
        }

        byte[] prefixed = new byte[data.length + 1];
        System.arraycopy(data, 0, prefixed, 1, data.length);
        int[] words = wordsLe4Even(prefixed);
        for (int i = 0; i < words.length; i++) {
            int w = words[i];
            int term = w * (i % 2 == 0 ? keyA : keyB);
            int off = Integer.rotateLeft(w, 16) * (i % 2 == 0 ? 0xEF0569FB : 0xC31713DB);
            if (i == 0) {
                term += CS64_ADJUSTMENT0 * factors[0];
                off += CS64_ADJUSTMENT1;
            }
            terms.add(term);
            offsets.add(off);
        }

        int swapAcc = 0, swapLast = 0, state = 0, acc = 0;
        for (int i = 0; i < terms.size(); i += 2) {
            int x = terms.get(i);
            int y = terms.get(i + 1);

            int t = Integer.rotateLeft(offsets.get(i) + x, 16);
            int q = t * 0x76F50F34;
            swapAcc += Integer.rotateLeft(q, 16) * 0xC3EFEA97 + q;

            t = Integer.rotateLeft(offsets.get(i + 1) + y, 16);
            q = t * 0x1881CE3C;
            swapLast = Integer.rotateLeft(q, 16) * 0x35BD1EC9 + q;
            swapAcc += swapLast;

            state = state * keyA + x;
            state = Integer.rotateLeft(state, 16) * 0xCF98B111;
            state = Integer.rotateLeft(state, 16) * 0x87085B9F;
            state = Integer.rotateLeft(state, 16) * 0x12CEB96D;
            state = Integer.rotateLeft(state, 16) * 0x257E1D83;
            acc += state;

            t = state * keyB + y;
            t = Integer.rotateLeft(t, 16) * 0xA27416F5;
            t = Integer.rotateLeft(t, 16) * 0xD38396FF;
            state = Integer.rotateLeft(Integer.rotateLeft(t, 16) * 0x7C932B89, 16) * 0xBFA49F69;
            acc += state;
        }
        return new int[]{swapLast ^ state, swapAcc ^ acc};
    }

    private boolean actualizarClockSkew(String rfc1123Date) {
        try {
            long serverEpoch = ZonedDateTime.parse(rfc1123Date, DateTimeFormatter.RFC_1123_DATE_TIME).toEpochSecond();
            long localEpoch = Instant.now().getEpochSecond();
            long nuevoSkew = serverEpoch - localEpoch;
            if (Math.abs(nuevoSkew - clockSkewSeconds.get()) > 30) {
                clockSkewSeconds.set(nuevoSkew);
                return true;
            }
            return false;
        } catch (Exception ignored) {
            return false;
        }
    }

    private String generarMuid() {
        byte[] bytes = new byte[16];
        secureRandom.nextBytes(bytes);
        return HexFormat.of().withUpperCase().formatHex(bytes);
    }

    private String formatearTimestampJs() {
        Instant adjusted = Instant.now().plusSeconds(clockSkewSeconds.get());
        DateTimeFormatter fmt = DateTimeFormatter.ofPattern(
                        "EEE MMM dd yyyy HH:mm:ss 'GMT+0000 (Coordinated Universal Time)'", Locale.US)
                .withZone(ZoneOffset.UTC);
        return fmt.format(adjusted);
    }

    private String escaparXml(String s) {
        return s.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&apos;");
    }

    private static class ClockSkewRetryException extends Exception {}
}
