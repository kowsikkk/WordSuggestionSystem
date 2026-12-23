import java.nio.file.Path;
import java.util.Collections;
import java.util.List;
import java.util.Scanner;

public class Main {

    public static void main(String[] args) {

        try {
            Path csvPath = TrieManager.resolveCsvPath();
            Path triePath = TrieManager.resolveTriePath(csvPath);

            TrieManager.LoadResult result = TrieManager.loadOrRebuild(csvPath, triePath);
            Trie trie = result.getTrie();

            System.out.printf("Loaded %d unique words (%d nodes) via %s in %.2f ms.%n",
                    result.getWordCount(),
                    result.getNodeCount(),
                    result.getInitMethod(),
                    result.getInitTimeMs());

            try (Scanner sc = new Scanner(System.in)) {

                while (true) {

                    System.out.println("\nEnter Prefix (or exit): ");

                    if (!sc.hasNextLine()) {
                        break;
                    }

                    String prefix = sc.nextLine();

                    if (prefix.equalsIgnoreCase("exit")) {
                        break;
                    }

                    List<String> suggestions = trie.getSuggestions(prefix);

                    if (suggestions.isEmpty()) {

                        System.out.println("No suggestions found.");

                    } else {

                        Collections.sort(suggestions);
                        System.out.println("Suggestions (" + suggestions.size() + "):");

                        for (String word : suggestions) {
                            System.out.println(word);
                        }
                    }
                }
            }

        } catch (Exception e) {
            e.printStackTrace();
        }
    }
}
