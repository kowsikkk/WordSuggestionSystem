import java.io.Serializable;
import java.util.ArrayList;
import java.util.List;

public class Trie implements Serializable {

    private static final long serialVersionUID = 1L;

    private TrieNode root;

    public Trie() {
        root = new TrieNode();
    }

    public void insert(String word) {

        TrieNode current = root;

        for (char ch : word.toLowerCase().toCharArray()) {
            current.children.putIfAbsent(ch, new TrieNode());
            current = current.children.get(ch);
        }

        current.isEndOfWord = true;
    }

    public List<String> getSuggestions(String prefix) {

        List<String> suggestions = new ArrayList<>();

        TrieNode current = root;

        for (char ch : prefix.toLowerCase().toCharArray()) {

            if (!current.children.containsKey(ch)) {
                return suggestions;
            }

            current = current.children.get(ch);
        }

        collectWords(current, prefix.toLowerCase(), suggestions);

        return suggestions;
    }

    private void collectWords(
            TrieNode node,
            String word,
            List<String> suggestions) {

        if (node.isEndOfWord) {
            suggestions.add(word);
        }

        for (char ch : node.children.keySet()) {
            collectWords(
                    node.children.get(ch),
                    word + ch,
                    suggestions);
        }
    }
}