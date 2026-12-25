FROM debian:trixie-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends g++ cmake make
WORKDIR /src
COPY . .
RUN cmake -S . -B build -DBUILD_TESTS=OFF && cmake --build build -j

FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends libstdc++6 && rm -rf /var/lib/apt/lists/*
COPY --from=build /src/build/edge /usr/local/bin/edge
USER nobody
ENTRYPOINT ["edge"]
