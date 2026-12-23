import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.ObjectInputFilter;
import java.io.ObjectInputStream;
import java.io.ObjectOutputStream;
import java.util.HashMap;

public class TrieSerializer {

    private static final ObjectInputFilter TRIE_FILTER = info -> {
        if (info.depth() > 100) {
            return ObjectInputFilter.Status.REJECTED;
        }
        Class<?> clazz = info.serialClass();
        if (clazz != null) {
            if (clazz == Trie.class
                    || clazz == TrieNode.class
                    || clazz == HashMap.class
                    || clazz == Character.class
                    || clazz == Number.class
                    || clazz == Object.class
                    || clazz.isArray()) {
                return ObjectInputFilter.Status.ALLOWED;
            }
            return ObjectInputFilter.Status.REJECTED;
        }
        return ObjectInputFilter.Status.UNDECIDED;
    };

    public static void saveTrie(Trie trie, String fileName) throws IOException {
        try (ObjectOutputStream out = new ObjectOutputStream(new FileOutputStream(fileName))) {
            out.writeObject(trie);
        }
        System.out.println("Trie saved successfully.");
    }

    public static Trie loadTrie(String fileName) throws IOException, ClassNotFoundException {
        try (ObjectInputStream in = new ObjectInputStream(new FileInputStream(fileName))) {
            in.setObjectInputFilter(TRIE_FILTER);
            Trie trie = (Trie) in.readObject();
            System.out.println("Trie loaded successfully.");
            return trie;
        }
    }
}
