import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import com.sun.net.httpserver.HttpServer;

public class BackendTestSuite {
    private static int passed = 0;
    private static int failed = 0;

    private static void check(String name, boolean condition, String detail) {
        if (condition) {
            passed++;
            System.out.println("PASS: " + name);
        } else {
            failed++;
            System.err.println("FAIL: " + name + " -> " + detail);
        }
    }

    public static void main(String[] args) throws Exception {
        Path tempDir = Files.createTempDirectory("trie-test-");
        try {
            // 1. Trie unit tests
            Trie unitTrie = new Trie();
            unitTrie.insert("Apple");
            unitTrie.insert("application");
            unitTrie.insert("apply");
            unitTrie.insert("banana");

            check("Trie word count", unitTrie.countWords() == 4, "got " + unitTrie.countWords());
            List<String> appRes = unitTrie.getSuggestions("app");
            Collections.sort(appRes);
            check("Trie prefix search 'app'", appRes.equals(List.of("apple", "application", "apply")), "got " + appRes);
            List<String> upperRes = unitTrie.getSuggestions("APP");
            Collections.sort(upperRes);
            check("Trie case-insensitive 'APP'", upperRes.equals(List.of("apple", "application", "apply")), "got " + upperRes);
            check("Trie nonexistent prefix", unitTrie.getSuggestions("xyz").isEmpty(), "expected empty");
            check("Trie empty prefix returns all", unitTrie.getSuggestions("").size() == 4, "got " + unitTrie.getSuggestions("").size());

            // 2. Serialization & checksum tests
            Path testCsv = tempDir.resolve("words.csv");
            Path testDat = tempDir.resolve("trie.dat");
            Files.writeString(testCsv, "apple\napplication\napply\nbanana\n", StandardCharsets.UTF_8);

            TrieManager.LoadResult r1 = TrieManager.loadOrRebuild(testCsv, testDat);
            check("First load builds from CSV", TrieManager.METHOD_CSV_BUILD.equals(r1.getInitMethod()), "got " + r1.getInitMethod());
            check("Checksum sidecar created", Files.isRegularFile(r1.getChecksumPath()), "missing sidecar");

            TrieManager.LoadResult r2 = TrieManager.loadOrRebuild(testCsv, testDat);
            check("Second load deserializes cache", TrieManager.METHOD_DESERIALIZATION.equals(r2.getInitMethod()), "got " + r2.getInitMethod());
            check("Deserialized word count matches", r2.getWordCount() == 4, "got " + r2.getWordCount());

            // 3. Outdated CSV detection
            Files.writeString(testCsv, "apple\napplication\napply\nbanana\ncat\n", StandardCharsets.UTF_8);
            TrieManager.LoadResult r3 = TrieManager.loadOrRebuild(testCsv, testDat);
            check("Modified CSV invalidates stale trie.dat", TrieManager.METHOD_CSV_BUILD.equals(r3.getInitMethod()), "got " + r3.getInitMethod());
            check("Updated word count is 5", r3.getWordCount() == 5, "got " + r3.getWordCount());

            // 4. Missing checksum file detection
            Files.deleteIfExists(r3.getChecksumPath());
            TrieManager.LoadResult r4 = TrieManager.loadOrRebuild(testCsv, testDat);
            check("Missing checksum forces CSV rebuild", TrieManager.METHOD_CSV_BUILD.equals(r4.getInitMethod()), "got " + r4.getInitMethod());

            // 5. Corrupted trie.dat recovery
            Files.write(testDat, new byte[] { 0x01, 0x02, 0x03, 0x04 });
            TrieManager.LoadResult r5 = TrieManager.loadOrRebuild(testCsv, testDat);
            check("Corrupted trie.dat safely rebuilds", TrieManager.METHOD_CSV_BUILD.equals(r5.getInitMethod()) && r5.getWordCount() == 5,
                    "got " + r5.getInitMethod() + ", words=" + r5.getWordCount());

            // 6. Real dataset & ApiServer HTTP tests
            Path realCsv = Path.of("src", "words.csv");
            Path realDat = Path.of("src", "trie.dat");
            TrieManager.LoadResult prod = TrieManager.loadOrRebuild(realCsv, realDat, false);
            check("Production dataset has >= 5000 words (7781)", prod.getWordCount() == 7781, "got " + prod.getWordCount());
            check("Production cache deserializes cleanly", TrieManager.METHOD_DESERIALIZATION.equals(prod.getInitMethod()), "got " + prod.getInitMethod());

            String primaryVercelOrigin = "https://word-trie-kk.vercel.app";
            String legacyVercelOrigin = "https://word-suggestion-system.vercel.app";
            Set<String> resolvedOrigins = ApiServer.resolveAllowedOrigins("https://demo.vercel.app/, *, https://*.evil.example");
            ApiServer api = new ApiServer(prod, resolvedOrigins);
            int testPort = 18089;
            HttpServer server = api.createServer(testPort);
            server.start();

            try {
                HttpClient client = HttpClient.newHttpClient();
                String base = "http://127.0.0.1:" + testPort;

                Set<String> defaultOrigins = ApiServer.resolveAllowedOrigins("*");
                check("Default CORS allows new Vercel origin and localhost only without legacy or wildcard",
                        defaultOrigins.contains(primaryVercelOrigin)
                                && !defaultOrigins.contains(legacyVercelOrigin)
                                && defaultOrigins.contains("http://localhost:3000")
                                && defaultOrigins.contains("http://127.0.0.1:3000")
                                && defaultOrigins.size() == 3
                                && !defaultOrigins.contains("*"),
                        "origins=" + defaultOrigins);

                Set<String> nullOrigins = ApiServer.resolveAllowedOrigins(null);
                check("resolveAllowedOrigins(null) includes new Vercel origin and localhost only",
                        nullOrigins.contains(primaryVercelOrigin)
                                && !nullOrigins.contains(legacyVercelOrigin)
                                && nullOrigins.contains("http://localhost:3000")
                                && nullOrigins.contains("http://127.0.0.1:3000")
                                && nullOrigins.size() == 3
                                && !nullOrigins.contains("*"),
                        "origins=" + nullOrigins);

                check("resolveAllowedOrigins trims trailing slash and rejects wildcard patterns",
                        resolvedOrigins.contains("https://demo.vercel.app")
                                && !resolvedOrigins.contains("https://demo.vercel.app/")
                                && !resolvedOrigins.contains(legacyVercelOrigin)
                                && !resolvedOrigins.contains("*")
                                && !resolvedOrigins.contains("https://*.evil.example"),
                        "origins=" + resolvedOrigins);

                String[] corsEndpoints = {
                        "/health",
                        "/health/ready",
                        "/api/health",
                        "/api/stats",
                        "/api/suggestions?prefix=app",
                        "/api/trie?prefix=app"
                };
                String[] trustedOrigins = {
                        primaryVercelOrigin,
                        "http://localhost:3000",
                        "http://127.0.0.1:3000",
                        "https://demo.vercel.app"
                };
                String[] untrustedOrigins = {
                        legacyVercelOrigin,
                        "https://evil.example",
                        "https://word-trie-kk.vercel.app.evil.example",
                        "https://other-preview.vercel.app"
                };

                for (String endpoint : corsEndpoints) {
                    for (String origin : trustedOrigins) {
                        HttpResponse<String> getResp = client.send(
                                HttpRequest.newBuilder(URI.create(base + endpoint))
                                        .header("Origin", origin)
                                        .GET().build(),
                                HttpResponse.BodyHandlers.ofString());
                        check("GET " + endpoint + " allows " + origin,
                                getResp.statusCode() == 200
                                        && origin.equals(getResp.headers().firstValue("Access-Control-Allow-Origin").orElse(""))
                                        && "Origin".equals(getResp.headers().firstValue("Vary").orElse(""))
                                        && "GET, OPTIONS".equals(getResp.headers().firstValue("Access-Control-Allow-Methods").orElse("")),
                                "status=" + getResp.statusCode() + ", acao=" + getResp.headers().firstValue("Access-Control-Allow-Origin"));

                        HttpResponse<String> optResp = client.send(
                                HttpRequest.newBuilder(URI.create(base + endpoint))
                                        .method("OPTIONS", HttpRequest.BodyPublishers.noBody())
                                        .header("Origin", origin)
                                        .header("Access-Control-Request-Method", "GET")
                                        .build(),
                                HttpResponse.BodyHandlers.ofString());
                        check("OPTIONS " + endpoint + " allows " + origin,
                                optResp.statusCode() == 204
                                        && origin.equals(optResp.headers().firstValue("Access-Control-Allow-Origin").orElse(""))
                                        && "Origin".equals(optResp.headers().firstValue("Vary").orElse(""))
                                        && "GET, OPTIONS".equals(optResp.headers().firstValue("Access-Control-Allow-Methods").orElse("")),
                                "status=" + optResp.statusCode() + ", acao=" + optResp.headers().firstValue("Access-Control-Allow-Origin"));
                    }

                    for (String badOrigin : untrustedOrigins) {
                        HttpResponse<String> badGet = client.send(
                                HttpRequest.newBuilder(URI.create(base + endpoint))
                                        .header("Origin", badOrigin)
                                        .GET().build(),
                                HttpResponse.BodyHandlers.ofString());
                        check("GET " + endpoint + " blocks " + badOrigin,
                                badGet.headers().firstValue("Access-Control-Allow-Origin").isEmpty(),
                                "unexpected acao=" + badGet.headers().firstValue("Access-Control-Allow-Origin"));

                        HttpResponse<String> badOpt = client.send(
                                HttpRequest.newBuilder(URI.create(base + endpoint))
                                        .method("OPTIONS", HttpRequest.BodyPublishers.noBody())
                                        .header("Origin", badOrigin)
                                        .header("Access-Control-Request-Method", "GET")
                                        .build(),
                                HttpResponse.BodyHandlers.ofString());
                        check("OPTIONS " + endpoint + " blocks " + badOrigin,
                                badOpt.statusCode() == 204
                                        && badOpt.headers().firstValue("Access-Control-Allow-Origin").isEmpty(),
                                "status=" + badOpt.statusCode() + ", unexpected acao=" + badOpt.headers().firstValue("Access-Control-Allow-Origin"));
                    }
                }

                HttpResponse<String> liveness = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/health"))
                                .header("Origin", primaryVercelOrigin)
                                .GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("GET /health -> 200 UP",
                        liveness.statusCode() == 200
                                && liveness.body().contains("\"status\":\"UP\"")
                                && liveness.body().contains("\"service\":\"WordSuggestionSystem\""),
                        "status=" + liveness.statusCode() + ", body=" + liveness.body());

                HttpResponse<String> livenessBadPath = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/health/unknown")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("GET /health/unknown -> 404", livenessBadPath.statusCode() == 404, "status=" + livenessBadPath.statusCode());

                HttpResponse<String> readiness = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/health/ready"))
                                .header("Origin", primaryVercelOrigin)
                                .GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("GET /health/ready -> 200 READY",
                        readiness.statusCode() == 200
                                && readiness.body().contains("\"status\":\"UP\"")
                                && readiness.body().contains("\"trie\":\"READY\"")
                                && readiness.body().contains("\"wordCount\":7781"),
                        "status=" + readiness.statusCode() + ", body=" + readiness.body());

                HttpResponse<String> health = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/health"))
                                .header("Origin", "http://localhost:3000")
                                .GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("GET /api/health -> 200", health.statusCode() == 200, "status=" + health.statusCode());
                check("Health contains ok & wordCount", health.body().contains("\"status\":\"ok\"") && health.body().contains("7781"), health.body());

                HttpResponse<String> stats = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/stats")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("GET /api/stats -> 200", stats.statusCode() == 200, "status=" + stats.statusCode());
                check("Stats includes CC BY 4.0 & checksum", stats.body().contains("CC BY 4.0") && stats.body().contains(prod.getCsvChecksum()), stats.body());

                HttpResponse<String> sugApp = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/suggestions?prefix=app")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("GET /api/suggestions?prefix=app -> 200", sugApp.statusCode() == 200, "status=" + sugApp.statusCode());
                check("Suggestions app has totalMatches=23 & apple", sugApp.body().contains("\"totalMatches\":23") && sugApp.body().contains("\"apple\""), sugApp.body());

                HttpResponse<String> sugEmpty = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/suggestions?prefix=&limit=10")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("Empty prefix exact totalMatches=7781 & truncated=true",
                        sugEmpty.body().contains("\"totalMatches\":7781") && sugEmpty.body().contains("\"returnedCount\":10") && sugEmpty.body().contains("\"truncated\":true"),
                        sugEmpty.body());

                HttpResponse<String> sugUpper = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/suggestions?prefix=APP")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("Case-insensitive API prefix APP -> 23", sugUpper.body().contains("\"totalMatches\":23"), sugUpper.body());

                HttpResponse<String> sugNone = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/suggestions?prefix=zzzz")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("Nonexistent prefix zzzz -> 0 matches", sugNone.body().contains("\"totalMatches\":0") && sugNone.body().contains("\"suggestions\":[]"), sugNone.body());

                HttpResponse<String> sugBad = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/suggestions?prefix=app123")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("Invalid prefix app123 -> 400", sugBad.statusCode() == 400, "status=" + sugBad.statusCode());

                String tooLong = "a".repeat(65);
                HttpResponse<String> sugLong = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/suggestions?prefix=" + tooLong)).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("Overlength prefix (65) -> 400", sugLong.statusCode() == 400, "status=" + sugLong.statusCode());

                HttpResponse<String> trieApp = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/trie?prefix=app&depth=3&maxNodes=45")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("GET /api/trie?prefix=app -> 200", trieApp.statusCode() == 200, "status=" + trieApp.statusCode());
                check("Trie app prefixExists=true & traversedPath", trieApp.body().contains("\"prefixExists\":true") && trieApp.body().contains("\"traversedPath\""), trieApp.body());

                HttpResponse<String> trieMiss = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/trie?prefix=zzz")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("GET /api/trie?prefix=zzz -> prefixExists=false", trieMiss.body().contains("\"prefixExists\":false"), trieMiss.body());

                HttpResponse<String> trieBad = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/trie?prefix=a$b")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("Invalid /api/trie prefix -> 400", trieBad.statusCode() == 400, "status=" + trieBad.statusCode());

                HttpResponse<String> method405 = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/health"))
                                .POST(HttpRequest.BodyPublishers.noBody()).build(),
                        HttpResponse.BodyHandlers.ofString());
                check("POST /api/health -> 405", method405.statusCode() == 405, "status=" + method405.statusCode());

                HttpResponse<String> notFound = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/doesnotexist")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("GET /api/doesnotexist -> 404", notFound.statusCode() == 404, "status=" + notFound.statusCode());

                HttpResponse<String> preflight = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/suggestions"))
                                .method("OPTIONS", HttpRequest.BodyPublishers.noBody())
                                .header("Origin", "https://demo.vercel.app")
                                .build(),
                        HttpResponse.BodyHandlers.ofString());
                check("OPTIONS preflight Vercel origin -> 204",
                        preflight.statusCode() == 204
                                && "https://demo.vercel.app".equals(preflight.headers().firstValue("Access-Control-Allow-Origin").orElse("")),
                        "status=" + preflight.statusCode());

                // 7. Concurrent requests test (24 parallel requests)
                int concurrent = 24;
                ExecutorService pool = Executors.newFixedThreadPool(8);
                CountDownLatch latch = new CountDownLatch(1);
                AtomicInteger okCount = new AtomicInteger(0);
                String[] prefixes = { "app", "car", "doc", "ele", "pro", "sys" };
                List<Future<?>> futures = new ArrayList<>();
                for (int i = 0; i < concurrent; i++) {
                    String p = prefixes[i % prefixes.length];
                    futures.add(pool.submit(() -> {
                        try {
                            latch.await();
                            HttpResponse<String> resp = client.send(
                                    HttpRequest.newBuilder(URI.create(base + "/api/suggestions?prefix=" + p)).GET().build(),
                                    HttpResponse.BodyHandlers.ofString());
                            if (resp.statusCode() == 200 && resp.body().contains("\"normalizedPrefix\":\"" + p + "\"")) {
                                okCount.incrementAndGet();
                            }
                        } catch (Exception e) {
                            e.printStackTrace();
                        }
                    }));
                }
                latch.countDown();
                for (Future<?> f : futures) {
                    f.get();
                }
                pool.shutdown();
                check("24 concurrent requests succeeded", okCount.get() == concurrent, "ok=" + okCount.get());
            } finally {
                stopServer(server);
            }

            // 8. Unready server tests (verifies Trie must be initialized before search/stats/ready)
            ApiServer unreadyApi = new ApiServer(null, ApiServer.resolveAllowedOrigins(null));
            int unreadyPort = 18090;
            HttpServer unreadyServer = unreadyApi.createServer(unreadyPort);
            unreadyServer.start();
            try {
                HttpClient client = HttpClient.newHttpClient();
                String base = "http://127.0.0.1:" + unreadyPort;

                HttpResponse<String> live = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/health")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("Unready server /health -> 200 UP", live.statusCode() == 200 && live.body().contains("\"status\":\"UP\""),
                        "status=" + live.statusCode() + ", body=" + live.body());

                HttpResponse<String> notReady = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/health/ready"))
                                .header("Origin", "https://word-trie-kk.vercel.app")
                                .GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("Unready server /health/ready -> 503 NOT_READY",
                        notReady.statusCode() == 503 && notReady.body().contains("\"trie\":\"NOT_READY\""),
                        "status=" + notReady.statusCode() + ", body=" + notReady.body());
                check("Unready server /health/ready preserves CORS for new Vercel origin",
                        "https://word-trie-kk.vercel.app".equals(
                                notReady.headers().firstValue("Access-Control-Allow-Origin").orElse("")),
                        "acao=" + notReady.headers().firstValue("Access-Control-Allow-Origin"));

                HttpResponse<String> apiHealthNotReady = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/health")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("Unready server /api/health -> 503",
                        apiHealthNotReady.statusCode() == 503 && apiHealthNotReady.body().contains("\"ready\":false"),
                        "status=" + apiHealthNotReady.statusCode());

                HttpResponse<String> sugNotReady = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/suggestions?prefix=app")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("Unready server /api/suggestions -> 503 TRIE_NOT_READY",
                        sugNotReady.statusCode() == 503 && sugNotReady.body().contains("TRIE_NOT_READY"),
                        "status=" + sugNotReady.statusCode());

                HttpResponse<String> statsNotReady = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/stats")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("Unready server /api/stats -> 503 TRIE_NOT_READY",
                        statsNotReady.statusCode() == 503 && statsNotReady.body().contains("TRIE_NOT_READY"),
                        "status=" + statsNotReady.statusCode());

                HttpResponse<String> trieNotReady = client.send(
                        HttpRequest.newBuilder(URI.create(base + "/api/trie?prefix=app")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("Unready server /api/trie -> 503 TRIE_NOT_READY",
                        trieNotReady.statusCode() == 503 && trieNotReady.body().contains("TRIE_NOT_READY"),
                        "status=" + trieNotReady.statusCode());
            } finally {
                stopServer(unreadyServer);
            }

            // 9. Empty Trie readiness check
            TrieManager.LoadResult emptyResult = new TrieManager.LoadResult(
                    new Trie(), TrieManager.METHOD_CSV_BUILD, 1.0, 0, 1, "empty", realCsv, realDat, realDat);
            ApiServer emptyApi = new ApiServer(emptyResult, ApiServer.resolveAllowedOrigins(null));
            int emptyPort = 18091;
            HttpServer emptyServer = emptyApi.createServer(emptyPort);
            emptyServer.start();
            try {
                HttpClient client = HttpClient.newHttpClient();
                HttpResponse<String> emptyReady = client.send(
                        HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + emptyPort + "/health/ready")).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                check("Empty Trie /health/ready -> 503 NOT_READY",
                        emptyReady.statusCode() == 503 && emptyReady.body().contains("NOT_READY"),
                        "status=" + emptyReady.statusCode());
            } finally {
                stopServer(emptyServer);
            }
        } finally {
            // Cleanup tempDir
            try (var walk = Files.walk(tempDir)) {
                walk.sorted(java.util.Comparator.reverseOrder()).forEach(p -> {
                    try { Files.deleteIfExists(p); } catch (Exception ignored) {}
                });
            }
        }

        System.out.println("====================================");
        System.out.println("TOTAL PASSED: " + passed + " | FAILED: " + failed);
        System.out.println("====================================");
        if (failed > 0) {
            System.exit(1);
        }
    }

    private static void stopServer(HttpServer server) {
        server.stop(0);
        if (server.getExecutor() instanceof ExecutorService) {
            ((ExecutorService) server.getExecutor()).shutdownNow();
        }
    }
}
