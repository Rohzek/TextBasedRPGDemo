#!/bin/sh
# Launch TextBasedRPGDemo on Linux / Raspberry Pi.
# Keep run.sh next to TextBasedRPGDemo.jar, or in the repo root
# after building with: ./gradlew jar
# Extra arguments are passed through, e.g.: ./run.sh --seed 42

# Resolve the script's real directory, following symlinks.
SCRIPT=$0
while [ -L "$SCRIPT" ]; do
    SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$SCRIPT")" && pwd)
    SCRIPT=$(readlink "$SCRIPT")
    case $SCRIPT in
        /*) ;;
        *) SCRIPT=$SCRIPT_DIR/$SCRIPT ;;
    esac
done
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$SCRIPT")" && pwd)

if [ -f "$SCRIPT_DIR/TextBasedRPGDemo.jar" ]; then
    GAME_JAR="$SCRIPT_DIR/TextBasedRPGDemo.jar"
elif [ -f "$SCRIPT_DIR/build/libs/TextBasedRPGDemo.jar" ]; then
    GAME_JAR="$SCRIPT_DIR/build/libs/TextBasedRPGDemo.jar"
elif [ -f "$SCRIPT_DIR/lib/TextBasedRPGDemo.jar" ]; then
    GAME_JAR="$SCRIPT_DIR/lib/TextBasedRPGDemo.jar"
else
    echo "Could not find TextBasedRPGDemo.jar next to run.sh," >&2
    echo "in build/libs/, or in lib/." >&2
    echo "Put run.sh in the same folder as the jar, or build it" >&2
    echo "first with: ./gradlew jar" >&2
    exit 1
fi

if ! command -v java >/dev/null 2>&1; then
    echo "Java was not found on your PATH." >&2
    echo "TextBasedRPGDemo needs Java 17 or newer:" >&2
    echo "https://adoptium.net/temurin/releases/?version=17" >&2
    exit 1
fi

exec java -jar "$GAME_JAR" "$@"
