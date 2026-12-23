# Stage 1: Compile Core Java sources with JDK 17
FROM eclipse-temurin:17-jdk-alpine AS build
WORKDIR /app

COPY src/ ./src/
RUN mkdir -p /app/classes && javac -encoding UTF-8 -d /app/classes src/*.java

# Stage 2: Minimal runtime image with JRE 17
FROM eclipse-temurin:17-jre-alpine
WORKDIR /app

# Create non-root user for security
RUN addgroup -S appgroup && adduser -S appuser -G appgroup

COPY --from=build /app/classes ./classes
COPY src/words.csv ./src/words.csv
COPY src/trie.dat ./src/trie.dat
COPY src/trie.dat.sha256 ./src/trie.dat.sha256

RUN chown -R appuser:appgroup /app
USER appuser

ENV PORT=8080 \
    WORDS_CSV_PATH=/app/src/words.csv \
    TRIE_DATA_PATH=/app/src/trie.dat \
    PERSIST_TRIE=false

EXPOSE 8080

CMD ["java", "-cp", "/app/classes", "ApiServer"]
