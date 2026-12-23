import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

public class TrieManager {

    public static final String METHOD_DESERIALIZATION = "Deserialization";
    public static final String METHOD_CSV_BUILD = "CSV Build";

    public static final class LoadResult {
        private final Trie trie;
        private final String initMethod;
        private final double initTimeMs;
        private final int wordCount;
        private final int nodeCount;
        private final String csvChecksum;
        private final Path csvPath;
        private final Path triePath;
        private final Path checksumPath;

        public LoadResult(
                Trie trie,
                String initMethod,
                double initTimeMs,
                int wordCount,
                int nodeCount,
                String csvChecksum,
                Path csvPath,
                Path triePath,
                Path checksumPath) {
            this.trie = trie;
            this.initMethod = initMethod;
            this.initTimeMs = initTimeMs;
            this.wordCount = wordCount;
            this.nodeCount = nodeCount;
            this.csvChecksum = csvChecksum;
            this.csvPath = csvPath;
            this.triePath = triePath;
            this.checksumPath = checksumPath;
        }

        public Trie getTrie() {
            return trie;
        }

        public String getInitMethod() {
            return initMethod;
        }

        public double getInitTimeMs() {
            return initTimeMs;
        }

        public int getWordCount() {
            return wordCount;
        }

        public int getNodeCount() {
            return nodeCount;
        }

        public String getCsvChecksum() {
            return csvChecksum;
        }

        public Path getCsvPath() {
            return csvPath;
        }

        public Path getTriePath() {
            return triePath;
        }

        public Path getChecksumPath() {
            return checksumPath;
        }
    }

    public static Path resolveCsvPath() {
        String envPath = System.getenv("WORDS_CSV_PATH");
        if (envPath != null && !envPath.isBlank()) {
            return Paths.get(envPath).toAbsolutePath().normalize();
        }
        Path defaultPath = Paths.get("src", "words.csv");
        if (Files.exists(defaultPath)) {
            return defaultPath.toAbsolutePath().normalize();
        }
        Path localPath = Paths.get("words.csv");
        return localPath.toAbsolutePath().normalize();
    }

    public static Path resolveTriePath(Path csvPath) {
        String envPath = System.getenv("TRIE_DATA_PATH");
        if (envPath != null && !envPath.isBlank()) {
            return Paths.get(envPath).toAbsolutePath().normalize();
        }
        Path parent = csvPath.getParent();
        if (parent != null) {
            return parent.resolve("trie.dat").toAbsolutePath().normalize();
        }
        return Paths.get("src", "trie.dat").toAbsolutePath().normalize();
    }

    public static Path resolveChecksumPath(Path triePath) {
        return Paths.get(triePath.toString() + ".sha256");
    }

    public static String computeSha256(Path filePath) throws IOException {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (InputStream in = Files.newInputStream(filePath)) {
                byte[] buffer = new byte[8192];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    digest.update(buffer, 0, read);
                }
            }
            byte[] hash = digest.digest();
            StringBuilder hex = new StringBuilder(hash.length * 2);
            for (byte b : hash) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 algorithm unavailable", e);
        }
    }

    public static LoadResult loadOrRebuild(Path csvPath, Path triePath) throws IOException {
        return loadOrRebuild(csvPath, triePath, true);
    }

    public static LoadResult loadOrRebuild(Path csvPath, Path triePath, boolean persistOnRebuild) throws IOException {
        long startNanos = System.nanoTime();

        if (!Files.isRegularFile(csvPath)) {
            throw new IOException("CSV dataset file not found: " + csvPath);
        }

        String currentChecksum = computeSha256(csvPath);
        Path checksumPath = resolveChecksumPath(triePath);

        if (canDeserialize(triePath, checksumPath, currentChecksum)) {
            try {
                Trie trie = TrieSerializer.loadTrie(triePath.toString());
                if (trie != null && trie.getRoot() != null) {
                    int wordCount = trie.countWords();
                    if (wordCount > 0) {
                        int nodeCount = trie.countNodes();
                        double elapsedMs = (System.nanoTime() - startNanos) / 1_000_000.0;
                        return new LoadResult(
                                trie,
                                METHOD_DESERIALIZATION,
                                elapsedMs,
                                wordCount,
                                nodeCount,
                                currentChecksum,
                                csvPath,
                                triePath,
                                checksumPath);
                    }
                }
                System.err.println("Deserialized Trie was empty or invalid. Rebuilding from CSV...");
            } catch (Exception e) {
                System.err.println("Failed to deserialize " + triePath.getFileName()
                        + " (" + e.getClass().getSimpleName() + ": " + e.getMessage()
                        + "). Rebuilding from CSV...");
            }
        }

        Trie trie = new Trie();
        CSVLoader.loadWords(csvPath.toString(), trie);

        int wordCount = trie.countWords();
        int nodeCount = trie.countNodes();

        if (persistOnRebuild) {
            try {
                Path parent = triePath.getParent();
                if (parent != null) {
                    Files.createDirectories(parent);
                }
                TrieSerializer.saveTrie(trie, triePath.toString());
                Files.writeString(checksumPath, currentChecksum + System.lineSeparator(), StandardCharsets.UTF_8);
            } catch (IOException e) {
                System.err.println("Warning: Could not persist rebuilt Trie (" + e.getMessage() + "). Continuing in memory.");
            }
        }

        double elapsedMs = (System.nanoTime() - startNanos) / 1_000_000.0;
        return new LoadResult(
                trie,
                METHOD_CSV_BUILD,
                elapsedMs,
                wordCount,
                nodeCount,
                currentChecksum,
                csvPath,
                triePath,
                checksumPath);
    }

    private static boolean canDeserialize(Path triePath, Path checksumPath, String currentChecksum) {
        if (!Files.isRegularFile(triePath)) {
            System.out.println("No cached trie.dat found. Building Trie from CSV...");
            return false;
        }
        if (!Files.isRegularFile(checksumPath)) {
            System.out.println("Checksum metadata missing for trie.dat. Rebuilding from CSV to prevent stale cache...");
            return false;
        }
        try {
            String storedChecksum = Files.readString(checksumPath, StandardCharsets.UTF_8).trim().toLowerCase();
            if (!currentChecksum.equals(storedChecksum)) {
                System.out.println("CSV checksum changed. Outdated trie.dat detected; rebuilding from CSV...");
                return false;
            }
            return true;
        } catch (IOException e) {
            System.err.println("Unable to read checksum file (" + e.getMessage() + "). Rebuilding from CSV...");
            return false;
        }
    }
}
