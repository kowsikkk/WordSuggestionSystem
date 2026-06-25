import java.io.*;

public class TrieSerializer {

    public static void saveTrie(Trie trie, String fileName)
            throws IOException {

        ObjectOutputStream out =
                new ObjectOutputStream(
                        new FileOutputStream(fileName));

        out.writeObject(trie);
        out.close();

        System.out.println("Trie saved successfully.");
    }

    public static Trie loadTrie(String fileName)
            throws IOException, ClassNotFoundException {

        ObjectInputStream in =
                new ObjectInputStream(
                        new FileInputStream(fileName));

        Trie trie = (Trie) in.readObject();

        in.close();

        System.out.println("Trie loaded successfully.");

        return trie;
    }
}