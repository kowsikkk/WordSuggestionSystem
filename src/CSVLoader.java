import java.io.BufferedReader;
import java.io.FileReader;
import java.io.IOException;

public class CSVLoader {

    public static void loadWords(
            String csvFile,
            Trie trie) throws IOException {

        BufferedReader br =
                new BufferedReader(
                        new FileReader(csvFile));

        String line;

        while ((line = br.readLine()) != null) {

            line = line.trim();

            if (!line.isEmpty()) {
                trie.insert(line);
            }
        }

        br.close();
    }
}