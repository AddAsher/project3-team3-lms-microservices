package com.syskan.lms.gateway;

import java.io.IOException;

import org.springframework.test.context.DynamicPropertyRegistry;
import org.testcontainers.containers.Container;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * One Redis container (same image as compose) for every test context, started once. Each context uses its
 * own database number so rate-limit buckets and revocation markers of one test class never leak into
 * another. Never the developer's own Redis on localhost:6379.
 */
final class TestRedis {

    static final GenericContainer<?> REDIS =
            new GenericContainer<>(DockerImageName.parse("redis:8.12.2-alpine")).withExposedPorts(6379);

    static {
        REDIS.start();
    }

    private TestRedis() {
    }

    static void register(DynamicPropertyRegistry registry, int database) {
        registry.add("spring.data.redis.host", REDIS::getHost);
        registry.add("spring.data.redis.port", () -> REDIS.getMappedPort(6379));
        registry.add("spring.data.redis.database", () -> database);
    }

    /** Runs a redis-cli command against one database, e.g. {@code cli(1, "FLUSHDB")}. */
    static String cli(int database, String... command) {
        String[] full = new String[command.length + 3];
        full[0] = "redis-cli";
        full[1] = "-n";
        full[2] = String.valueOf(database);
        System.arraycopy(command, 0, full, 3, command.length);
        try {
            Container.ExecResult result = REDIS.execInContainer(full);
            return result.getStdout().trim();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }
}
