import java.io.File;
import java.util.List;
import java.util.Scanner;

public class Main {

    private static final String CSV_FILE = "src\\words.csv";
    private static final String TRIE_FILE = "src\\trie.dat";

    public static void main(String[] args) {

        try {

            Trie trie;

            File file = new File(TRIE_FILE);

            if (file.exists()) {

                trie = TrieSerializer.loadTrie(TRIE_FILE);

            } else {

                trie = new Trie();

                CSVLoader.loadWords(CSV_FILE, trie);

                TrieSerializer.saveTrie(trie, TRIE_FILE);
            }

            Scanner sc = new Scanner(System.in);

            while (true) {

                System.out.println("\nEnter Prefix (or exit): ");

                String prefix = sc.nextLine();

                if (prefix.equalsIgnoreCase("exit")) {
                    break;
                }

                List<String> suggestions =
                        trie.getSuggestions(prefix);

                if (suggestions.isEmpty()) {

                    System.out.println("No suggestions found.");

                } else {

                    System.out.println("Suggestions:");

                    for (String word : suggestions) {
                        System.out.println(word);
                    }
                }
            }

            sc.close();

        } catch (Exception e) {
            e.printStackTrace();
        }
    }
}