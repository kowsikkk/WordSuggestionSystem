# Dataset License & Attribution

## Dataset: `src/words.csv`

The word list in `src/words.csv` combines:

1. **Electronic Frontier Foundation (EFF) Large Wordlist** (`eff_large_wordlist.txt`)
   - **Author / Creator:** Joseph Bonneau, Electronic Frontier Foundation (2016)
   - **Source:** https://www.eff.org/dice
   - **Raw URL:** https://www.eff.org/files/2016/07/18/eff_large_wordlist.txt
   - **Copyright Policy:** https://www.eff.org/copyright
   - **License:** Creative Commons Attribution 4.0 International (**CC BY 4.0**)
   - **License Text:** https://creativecommons.org/licenses/by/4.0/

   > **License verification note:** Both https://www.eff.org/dice and the 2016 release announcement link to EFF's copyright policy (https://www.eff.org/copyright), whose policy text states that all original EFF material may be freely distributed under the **Creative Commons Attribution 4.0 International License (CC-BY)** unless otherwise noted. (The legacy badge image on that page still links to `creativecommons.org/licenses/by/3.0/us/`, which is why older third-party summaries cite CC BY 3.0 US.)

2. **Original Project Seed Words (13 entries)**
   - Preserved from the initial repository commit (`apple`, `application`, `apply`, `banana`, `bat`, `ball`, `cat`, `car`, `care`, `dog`, `door`, `doctor`, `elephant`).

## Modifications Applied

To normalize the dataset for lowercase ASCII prefix lookup in the Java Trie:

- Stripped EFF dice-roll numeric indices.
- Normalized all words to lowercase.
- Merged all 13 original project words (0 original words missing).
- Removed 4 hyphenated/non-alphabetic entries (`drop-down`, `felt-tip`, `t-shirt`, `yo-yo`).
- Removed 4 duplicate entries already present in the original list (`apple`, `apply`, `banana`, `elephant`).
- Sorted entries alphabetically and saved as UTF-8 (one word per line, LF line endings).
- Final unique word count: **7,781** (`src/words.csv`, SHA-256: `609b9c2a6260bb99f4b2e14bbd341de3a94ba1e3f40fb3d877f9668157dfb6af`).

## Attribution & Disclaimer

This dataset is redistributed in modified form under the terms of the **Creative Commons Attribution 4.0 International (CC BY 4.0)** license. Full credit for the EFF Large Wordlist belongs to the **Electronic Frontier Foundation**. No endorsement by EFF is implied.
