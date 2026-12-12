# Build: docker build -t lms/content-service:dev services/content-service
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /workspace
COPY pom.xml ./
RUN mvn -q -B dependency:go-offline
COPY src/ src/
RUN mvn -q -B package -DskipTests \
 && java -Djarmode=tools -jar target/content-service-*.jar extract --layers --launcher --destination extracted

FROM eclipse-temurin:21-jre
RUN useradd --system --uid 10001 app
WORKDIR /app
COPY --from=build /workspace/extracted/dependencies/ ./
COPY --from=build /workspace/extracted/spring-boot-loader/ ./
COPY --from=build /workspace/extracted/snapshot-dependencies/ ./
COPY --from=build /workspace/extracted/application/ ./
USER app
EXPOSE 8083
# The runtime image has no curl or wget, so the healthcheck lives in compose (M1).
# Low DNS cache so requests spread across compose replicas (ASSUMPTIONS D-04).
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-Dsun.net.inetaddr.ttl=10", "org.springframework.boot.loader.launch.JarLauncher"]
