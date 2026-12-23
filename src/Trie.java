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

    private void collectWords(TrieNode node, String word, List<String> suggestions) {

        if (node.isEndOfWord) {
            suggestions.add(word);
        }

        for (char ch : node.children.keySet()) {
            collectWords(node.children.get(ch), word + ch, suggestions);
        }
    }

    public TrieNode findNode(String prefix) {
        if (prefix == null) {
            return null;
        }
        TrieNode current = root;
        for (char ch : prefix.toLowerCase().toCharArray()) {
            current = current.children.get(ch);
            if (current == null) {
                return null;
            }
        }
        return current;
    }

    public TrieNode getRoot() {
        return root;
    }

    public int countWords() {
        return countWords(root);
    }

    private int countWords(TrieNode node) {
        int count = node.isEndOfWord ? 1 : 0;
        for (TrieNode child : node.children.values()) {
            count += countWords(child);
        }
        return count;
    }

    public int countNodes() {
        return countNodes(root);
    }

    private int countNodes(TrieNode node) {
        int count = 1;
        for (TrieNode child : node.children.values()) {
            count += countNodes(child);
        }
        return count;
    }
}
