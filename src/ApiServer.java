import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Pattern;

public class ApiServer {

    private static final int DEFAULT_PORT = 8080;
    private static final int DEFAULT_LIMIT = 50;
    private static final int MAX_LIMIT = 100;
    private static final int MAX_PREFIX_LENGTH = 64;
    private static final int DEFAULT_TREE_DEPTH = 3;
    private static final int MAX_TREE_DEPTH = 5;
    private static final int DEFAULT_TREE_MAX_NODES = 45;
    private static final int MAX_TREE_MAX_NODES = 80;
    private static final int MAX_CHILDREN_PER_NODE = 10;

    private static final String SERVICE_NAME = "WordSuggestionSystem";
    private static final String DEPLOYED_FRONTEND_ORIGIN = "https://word-trie-kk.vercel.app";
    private static final List<String> DEFAULT_ALLOWED_ORIGINS = List.of(
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            DEPLOYED_FRONTEND_ORIGIN
    );
    private static final String DATASET_SOURCE = "Electronic Frontier Foundation (EFF) Large Wordlist + Original 13 Project Words";
    private static final String DATASET_LICENSE = "Creative Commons Attribution 4.0 International (CC BY 4.0)";

    private static final Pattern VALID_PREFIX_PATTERN = Pattern.compile("^[a-zA-Z]*$");

    private final TrieManager.LoadResult loadResult;
    private final Set<String> allowedOrigins;
    private final long serverStartTimeMs;

    public ApiServer(TrieManager.LoadResult loadResult, Set<String> allowedOrigins) {
        this.loadResult = loadResult;
        this.allowedOrigins = Collections.unmodifiableSet(new HashSet<>(allowedOrigins));
        this.serverStartTimeMs = System.currentTimeMillis();
    }

    public static void main(String[] args) throws IOException {
        int port = parsePort(System.getenv("PORT"), DEFAULT_PORT);
        Path csvPath = TrieManager.resolveCsvPath();
        Path triePath = TrieManager.resolveTriePath(csvPath);
        boolean persistOnRebuild = !"false".equalsIgnoreCase(System.getenv("PERSIST_TRIE"));

        TrieManager.LoadResult result = TrieManager.loadOrRebuild(csvPath, triePath, persistOnRebuild);
        Set<String> allowedOrigins = resolveAllowedOrigins(System.getenv("ALLOWED_ORIGINS"));

        ApiServer api = new ApiServer(result, allowedOrigins);
        HttpServer server = api.createServer(port);
        server.start();

        System.out.println("====================================================");
        System.out.println("Word Suggestion System API started");
        System.out.println("Listening on: http://0.0.0.0:" + port);
        System.out.println("Dataset CSV:  " + result.getCsvPath());
        System.out.println("Trie cache:   " + result.getTriePath());
        System.out.println("Init method:  " + result.getInitMethod());
        System.out.printf("Init time:    %.3f ms%n", result.getInitTimeMs());
        System.out.println("Unique words: " + result.getWordCount());
        System.out.println("Trie nodes:   " + result.getNodeCount());
        System.out.println("CSV SHA-256:  " + result.getCsvChecksum());
        System.out.println("CORS origins: " + allowedOrigins);
        System.out.println("====================================================");

        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            System.out.println("Shutting down Word Suggestion System API...");
            server.stop(2);
        }));
    }

    public HttpServer createServer(int port) throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress("0.0.0.0", port), 0);
        int threads = Math.max(8, Runtime.getRuntime().availableProcessors() * 2);
        server.setExecutor(Executors.newFixedThreadPool(threads));

        server.createContext("/health", this::handleLiveness);
        server.createContext("/health/ready", this::handleReadiness);
        server.createContext("/api/health", this::handleHealth);
        server.createContext("/api/stats", this::handleStats);
        server.createContext("/api/suggestions", this::handleSuggestions);
        server.createContext("/api/trie", this::handleTrie);
        server.createContext("/", this::handleFallback);

        return server;
    }

    private boolean isTrieReady() {
        if (loadResult == null) {
            return false;
        }
        Trie trie = loadResult.getTrie();
        if (trie == null) {
            return false;
        }
        TrieNode root = trie.getRoot();
        if (root == null || root.children == null) {
            return false;
        }
        return loadResult.getWordCount() > 0
                && loadResult.getNodeCount() > 0
                && (!root.children.isEmpty() || root.isEndOfWord);
    }

    private boolean ensureTrieReady(HttpExchange exchange) throws IOException {
        if (isTrieReady()) {
            return true;
        }
        sendError(exchange, 503, "TRIE_NOT_READY",
                "The Trie word dataset is not ready yet. Please try again shortly.");
        return false;
    }

    private void handleLiveness(HttpExchange exchange) throws IOException {
        if (handleCorsAndMethod(exchange)) {
            return;
        }
        if (!"/health".equals(exchange.getRequestURI().getPath())) {
            sendError(exchange, 404, "NOT_FOUND",
                    "Endpoint not found. Available endpoints: /health, /health/ready, /api/health, /api/stats, /api/suggestions, /api/trie");
            return;
        }
        try {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("status", "UP");
            body.put("service", SERVICE_NAME);
            body.put("uptimeMs", System.currentTimeMillis() - serverStartTimeMs);
            body.put("timestamp", Instant.now().toString());
            sendJson(exchange, 200, body);
        } catch (Exception e) {
            sendError(exchange, 500, "INTERNAL_ERROR", "An unexpected error occurred.");
        }
    }

    private void handleReadiness(HttpExchange exchange) throws IOException {
        if (handleCorsAndMethod(exchange)) {
            return;
        }
        if (!"/health/ready".equals(exchange.getRequestURI().getPath())) {
            sendError(exchange, 404, "NOT_FOUND",
                    "Endpoint not found. Available endpoints: /health, /health/ready, /api/health, /api/stats, /api/suggestions, /api/trie");
            return;
        }
        try {
            if (!isTrieReady()) {
                Map<String, Object> body = new LinkedHashMap<>();
                body.put("status", "DOWN");
                body.put("service", SERVICE_NAME);
                body.put("trie", "NOT_READY");
                body.put("message", "Trie dataset is not initialized yet.");
                body.put("timestamp", Instant.now().toString());
                sendJson(exchange, 503, body);
                return;
            }
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("status", "UP");
            body.put("service", SERVICE_NAME);
            body.put("trie", "READY");
            body.put("wordCount", loadResult.getWordCount());
            body.put("nodeCount", loadResult.getNodeCount());
            body.put("initMethod", loadResult.getInitMethod());
            body.put("timestamp", Instant.now().toString());
            sendJson(exchange, 200, body);
        } catch (Exception e) {
            sendError(exchange, 500, "INTERNAL_ERROR", "An unexpected error occurred.");
        }
    }

    private void handleHealth(HttpExchange exchange) throws IOException {
        if (handleCorsAndMethod(exchange)) {
            return;
        }
        if (!"/api/health".equals(exchange.getRequestURI().getPath())) {
            sendError(exchange, 404, "NOT_FOUND",
                    "Endpoint not found. Available endpoints: /health, /health/ready, /api/health, /api/stats, /api/suggestions, /api/trie");
            return;
        }
        try {
            boolean ready = isTrieReady();
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("status", ready ? "ok" : "starting");
            body.put("service", "Word Suggestion System API");
            body.put("ready", ready);
            body.put("trie", ready ? "READY" : "NOT_READY");
            body.put("wordCount", ready ? loadResult.getWordCount() : 0);
            body.put("initMethod", loadResult != null ? loadResult.getInitMethod() : "Unavailable");
            body.put("uptimeMs", System.currentTimeMillis() - serverStartTimeMs);
            body.put("timestamp", Instant.now().toString());
            sendJson(exchange, ready ? 200 : 503, body);
        } catch (Exception e) {
            sendError(exchange, 500, "INTERNAL_ERROR", "An unexpected error occurred.");
        }
    }

    private void handleStats(HttpExchange exchange) throws IOException {
        if (handleCorsAndMethod(exchange)) {
            return;
        }
        if (!ensureTrieReady(exchange)) {
            return;
        }
        try {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("wordCount", loadResult.getWordCount());
            body.put("nodeCount", loadResult.getNodeCount());
            body.put("initMethod", loadResult.getInitMethod());
            body.put("initTimeMs", round3(loadResult.getInitTimeMs()));
            body.put("csvChecksum", loadResult.getCsvChecksum());
            body.put("serializedFileExists", Files.isRegularFile(loadResult.getTriePath()));
            body.put("datasetSource", DATASET_SOURCE);
            body.put("datasetLicense", DATASET_LICENSE);
            body.put("maxPrefixLength", MAX_PREFIX_LENGTH);
            body.put("defaultLimit", DEFAULT_LIMIT);
            body.put("maxLimit", MAX_LIMIT);
            body.put("defaultTreeDepth", DEFAULT_TREE_DEPTH);
            body.put("maxTreeDepth", MAX_TREE_DEPTH);
            body.put("defaultTreeMaxNodes", DEFAULT_TREE_MAX_NODES);
            body.put("maxTreeMaxNodes", MAX_TREE_MAX_NODES);
            sendJson(exchange, 200, body);
        } catch (Exception e) {
            sendError(exchange, 500, "INTERNAL_ERROR", "An unexpected error occurred.");
        }
    }

    private void handleSuggestions(HttpExchange exchange) throws IOException {
        if (handleCorsAndMethod(exchange)) {
            return;
        }
        if (!ensureTrieReady(exchange)) {
            return;
        }
        try {
            Map<String, String> params = parseQueryParams(exchange.getRequestURI().getRawQuery());
            String rawPrefix = params.getOrDefault("prefix", "");
            String prefix = rawPrefix.trim();

            if (!isValidPrefix(prefix)) {
                sendError(exchange, 400, "INVALID_PREFIX",
                        "Prefix must contain only English letters (A-Z) and be at most " + MAX_PREFIX_LENGTH + " characters.");
                return;
            }

            int limit = parseBoundedInt(params.get("limit"), DEFAULT_LIMIT, 1, MAX_LIMIT);
            String normalizedPrefix = prefix.toLowerCase();

            long startNanos = System.nanoTime();
            List<String> allMatches = loadResult.getTrie().getSuggestions(normalizedPrefix);
            Collections.sort(allMatches);
            long elapsedNanos = System.nanoTime() - startNanos;

            int totalMatches = allMatches.size();
            boolean truncated = totalMatches > limit;
            List<String> limited = truncated ? new ArrayList<>(allMatches.subList(0, limit)) : allMatches;

            Map<String, Object> body = new LinkedHashMap<>();
            body.put("prefix", prefix);
            body.put("normalizedPrefix", normalizedPrefix);
            body.put("totalMatches", totalMatches);
            body.put("returnedCount", limited.size());
            body.put("limit", limit);
            body.put("truncated", truncated);
            body.put("executionTimeMs", round4(elapsedNanos / 1_000_000.0));
            body.put("executionTimeMicros", round2(elapsedNanos / 1_000.0));
            body.put("suggestions", limited);

            sendJson(exchange, 200, body);
        } catch (IllegalArgumentException e) {
            sendError(exchange, 400, "INVALID_PARAMETER", e.getMessage());
        } catch (Exception e) {
            sendError(exchange, 500, "INTERNAL_ERROR", "An unexpected error occurred.");
        }
    }

    private void handleTrie(HttpExchange exchange) throws IOException {
        if (handleCorsAndMethod(exchange)) {
            return;
        }
        if (!ensureTrieReady(exchange)) {
            return;
        }
        try {
            Map<String, String> params = parseQueryParams(exchange.getRequestURI().getRawQuery());
            String rawPrefix = params.getOrDefault("prefix", "");
            String prefix = rawPrefix.trim();

            if (!isValidPrefix(prefix)) {
                sendError(exchange, 400, "INVALID_PREFIX",
                        "Prefix must contain only English letters (A-Z) and be at most " + MAX_PREFIX_LENGTH + " characters.");
                return;
            }

            int maxDepth = parseBoundedInt(params.get("depth"), DEFAULT_TREE_DEPTH, 1, MAX_TREE_DEPTH);
            int maxNodes = parseBoundedInt(params.get("maxNodes"), DEFAULT_TREE_MAX_NODES, 1, MAX_TREE_MAX_NODES);
            String normalizedPrefix = prefix.toLowerCase();

            long startNanos = System.nanoTime();
            Trie trie = loadResult.getTrie();
            TrieNode root = trie.getRoot();

            List<Map<String, Object>> traversedPath = new ArrayList<>();
            Map<String, Object> rootStep = new LinkedHashMap<>();
            rootStep.put("char", "");
            rootStep.put("label", "root");
            rootStep.put("wordSoFar", "");
            rootStep.put("isEndOfWord", root.isEndOfWord);
            rootStep.put("childCount", root.children.size());
            rootStep.put("exists", true);
            traversedPath.add(rootStep);

            TrieNode current = root;
            boolean prefixExists = true;
            StringBuilder wordSoFar = new StringBuilder();

            for (char ch : normalizedPrefix.toCharArray()) {
                wordSoFar.append(ch);
                TrieNode next = (current != null) ? current.children.get(ch) : null;
                boolean exists = next != null;
                if (!exists) {
                    prefixExists = false;
                }
                Map<String, Object> step = new LinkedHashMap<>();
                step.put("char", String.valueOf(ch));
                step.put("label", String.valueOf(ch));
                step.put("wordSoFar", wordSoFar.toString());
                step.put("isEndOfWord", exists && next.isEndOfWord);
                step.put("childCount", exists ? next.children.size() : 0);
                step.put("exists", exists);
                traversedPath.add(step);
                current = next;
            }

            AtomicInteger nodeBudget = new AtomicInteger(maxNodes);
            boolean[] truncatedFlag = new boolean[] { false };
            Map<String, Object> subtree = null;

            if (prefixExists && current != null) {
                String label = normalizedPrefix.isEmpty()
                        ? "root"
                        : String.valueOf(normalizedPrefix.charAt(normalizedPrefix.length() - 1));
                subtree = buildSubtree(
                        current,
                        normalizedPrefix.isEmpty() ? "" : String.valueOf(normalizedPrefix.charAt(normalizedPrefix.length() - 1)),
                        label,
                        normalizedPrefix,
                        true,
                        0,
                        maxDepth,
                        nodeBudget,
                        truncatedFlag);
            }

            long elapsedNanos = System.nanoTime() - startNanos;
            int nodesReturned = maxNodes - nodeBudget.get();

            Map<String, Object> body = new LinkedHashMap<>();
            body.put("prefix", prefix);
            body.put("normalizedPrefix", normalizedPrefix);
            body.put("prefixExists", prefixExists);
            body.put("traversedPath", traversedPath);
            body.put("subtree", subtree);
            body.put("nodesReturned", Math.max(0, nodesReturned));
            body.put("maxDepth", maxDepth);
            body.put("maxNodes", maxNodes);
            body.put("maxChildrenPerNode", MAX_CHILDREN_PER_NODE);
            body.put("truncated", truncatedFlag[0]);
            body.put("executionTimeMs", round4(elapsedNanos / 1_000_000.0));
            body.put("executionTimeMicros", round2(elapsedNanos / 1_000.0));

            sendJson(exchange, 200, body);
        } catch (IllegalArgumentException e) {
            sendError(exchange, 400, "INVALID_PARAMETER", e.getMessage());
        } catch (Exception e) {
            sendError(exchange, 500, "INTERNAL_ERROR", "An unexpected error occurred.");
        }
    }

    private Map<String, Object> buildSubtree(
            TrieNode node,
            String ch,
            String label,
            String fullWord,
            boolean onPath,
            int depth,
            int maxDepth,
            AtomicInteger nodeBudget,
            boolean[] truncatedFlag) {

        nodeBudget.decrementAndGet();

        Map<String, Object> dto = new LinkedHashMap<>();
        dto.put("char", ch);
        dto.put("label", label);
        dto.put("fullWord", fullWord);
        dto.put("isEndOfWord", node.isEndOfWord);
        dto.put("onPath", onPath);
        dto.put("childCount", node.children.size());

        List<Map<String, Object>> childrenList = new ArrayList<>();
        int omittedChildren = 0;

        if (depth < maxDepth && !node.children.isEmpty()) {
            TreeSet<Character> sortedKeys = new TreeSet<>(node.children.keySet());
            int added = 0;
            for (char childChar : sortedKeys) {
                if (added >= MAX_CHILDREN_PER_NODE || nodeBudget.get() <= 0) {
                    omittedChildren = sortedKeys.size() - added;
                    truncatedFlag[0] = true;
                    break;
                }
                TrieNode childNode = node.children.get(childChar);
                Map<String, Object> childDto = buildSubtree(
                        childNode,
                        String.valueOf(childChar),
                        String.valueOf(childChar),
                        fullWord + childChar,
                        false,
                        depth + 1,
                        maxDepth,
                        nodeBudget,
                        truncatedFlag);
                childrenList.add(childDto);
                added++;
            }
        } else if (!node.children.isEmpty()) {
            omittedChildren = node.children.size();
            truncatedFlag[0] = true;
        }

        dto.put("omittedChildren", omittedChildren);
        dto.put("children", childrenList);
        return dto;
    }

    private void handleFallback(HttpExchange exchange) throws IOException {
        if (handleCorsAndMethod(exchange)) {
            return;
        }
        sendError(exchange, 404, "NOT_FOUND",
                "Endpoint not found. Available endpoints: /health, /health/ready, /api/health, /api/stats, /api/suggestions, /api/trie");
    }

    private boolean handleCorsAndMethod(HttpExchange exchange) throws IOException {
        applyCorsAndSecurityHeaders(exchange);
        String method = exchange.getRequestMethod();
        if ("OPTIONS".equalsIgnoreCase(method)) {
            exchange.sendResponseHeaders(204, -1);
            exchange.close();
            return true;
        }
        if (!"GET".equalsIgnoreCase(method)) {
            sendError(exchange, 405, "METHOD_NOT_ALLOWED", "Only GET and OPTIONS methods are supported.");
            return true;
        }
        return false;
    }

    private void applyCorsAndSecurityHeaders(HttpExchange exchange) {
        Headers responseHeaders = exchange.getResponseHeaders();
        String origin = exchange.getRequestHeaders().getFirst("Origin");

        if (origin != null && allowedOrigins.contains(origin)) {
            responseHeaders.set("Access-Control-Allow-Origin", origin);
            responseHeaders.set("Vary", "Origin");
            responseHeaders.set("Access-Control-Allow-Methods", "GET, OPTIONS");
            responseHeaders.set("Access-Control-Allow-Headers", "Content-Type, Accept");
            responseHeaders.set("Access-Control-Max-Age", "3600");
        }

        responseHeaders.set("X-Content-Type-Options", "nosniff");
        responseHeaders.set("Referrer-Policy", "no-referrer");
        responseHeaders.set("Cache-Control", "no-store");
    }

    private void sendJson(HttpExchange exchange, int statusCode, Map<String, Object> body) throws IOException {
        byte[] bytes = JsonUtil.stringify(body).getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        exchange.sendResponseHeaders(statusCode, bytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(bytes);
        }
    }

    private void sendError(HttpExchange exchange, int statusCode, String code, String message) throws IOException {
        Map<String, Object> error = new LinkedHashMap<>();
        error.put("error", message);
        error.put("code", code);
        error.put("status", statusCode);
        sendJson(exchange, statusCode, error);
    }

    private static boolean isValidPrefix(String prefix) {
        if (prefix.length() > MAX_PREFIX_LENGTH) {
            return false;
        }
        return VALID_PREFIX_PATTERN.matcher(prefix).matches();
    }

    private static int parseBoundedInt(String raw, int defaultValue, int min, int max) {
        if (raw == null || raw.isBlank()) {
            return defaultValue;
        }
        final int value;
        try {
            value = Integer.parseInt(raw.trim());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("Numeric parameter must be a valid integer.");
        }
        if (value < min) {
            return min;
        }
        return Math.min(value, max);
    }

    private static Map<String, String> parseQueryParams(String rawQuery) {
        Map<String, String> params = new HashMap<>();
        if (rawQuery == null || rawQuery.isEmpty()) {
            return params;
        }
        String[] pairs = rawQuery.split("&");
        for (String pair : pairs) {
            if (pair.isEmpty()) {
                continue;
            }
            int idx = pair.indexOf('=');
            if (idx >= 0) {
                String key = URLDecoder.decode(pair.substring(0, idx), StandardCharsets.UTF_8);
                String val = URLDecoder.decode(pair.substring(idx + 1), StandardCharsets.UTF_8);
                params.put(key, val);
            } else {
                String key = URLDecoder.decode(pair, StandardCharsets.UTF_8);
                params.put(key, "");
            }
        }
        return params;
    }

    private static int parsePort(String rawPort, int defaultPort) {
        if (rawPort == null || rawPort.isBlank()) {
            return defaultPort;
        }
        try {
            int port = Integer.parseInt(rawPort.trim());
            if (port > 0 && port <= 65535) {
                return port;
            }
        } catch (NumberFormatException ignored) {
        }
        return defaultPort;
    }

    static Set<String> resolveAllowedOrigins(String rawOrigins) {
        Set<String> origins = new LinkedHashSet<>(DEFAULT_ALLOWED_ORIGINS);

        if (rawOrigins != null && !rawOrigins.isBlank()) {
            String[] parts = rawOrigins.split(",");
            for (String part : parts) {
                String trimmed = part.trim();
                while (trimmed.endsWith("/")) {
                    trimmed = trimmed.substring(0, trimmed.length() - 1);
                }
                if (!trimmed.isEmpty() && !trimmed.contains("*")) {
                    origins.add(trimmed);
                }
            }
        }
        return origins;
    }

    private static double round2(double value) {
        return Math.round(value * 100.0) / 100.0;
    }

    private static double round3(double value) {
        return Math.round(value * 1000.0) / 1000.0;
    }

    private static double round4(double value) {
        return Math.round(value * 10000.0) / 10000.0;
    }
}
