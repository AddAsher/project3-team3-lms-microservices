package com.syskan.lms.gateway.routing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.UnknownHostException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutionException;

import io.netty.resolver.AddressResolver;
import io.netty.util.concurrent.ImmediateEventExecutor;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Mono;
import reactor.netty.DisposableServer;
import reactor.netty.http.client.HttpClient;
import reactor.netty.http.server.HttpServer;
import reactor.netty.resources.ConnectionProvider;

/** New connections take a service's replicas in turn, sorted, IPv4 first, the others as fallback; an unknown name fails. */
class ReplicaRotatingResolverGroupTest {

    private static final Map<String, InetAddress[]> DNS = Map.of(
            "course-service", addresses("10.0.0.12", "10.0.0.11"),
            "identity-service", addresses("10.0.0.21", "10.0.0.22", "10.0.0.23"),
            "dual-stack", addresses("::1", "127.0.0.1"),
            "ipv6-only", addresses("fd00::2", "fd00::1"),
            "empty", new InetAddress[0]);

    private final ReplicaRotatingResolverGroup group = new ReplicaRotatingResolverGroup(host -> {
        InetAddress[] answer = DNS.get(host);
        if (answer == null) {
            throw new UnknownHostException(host);
        }
        return answer;
    });

    @Test
    void replicasAreTakenInTurnSortedByAddress() throws Exception {
        assertThat(turns("course-service", 4)).containsExactly("10.0.0.11", "10.0.0.12", "10.0.0.11", "10.0.0.12");
    }

    @Test
    void eachServiceHasItsOwnTurn() throws Exception {
        group.next("course-service");

        assertThat(turns("identity-service", 3)).containsExactly("10.0.0.21", "10.0.0.22", "10.0.0.23");
    }

    @Test
    void ipv4IsPreferredOverIpv6() throws Exception {
        assertThat(turns("dual-stack", 2)).containsExactly("127.0.0.1", "127.0.0.1");
        assertThat(turns("ipv6-only", 2)).containsExactly("fd00:0:0:0:0:0:0:1", "fd00:0:0:0:0:0:0:2");
    }

    @Test
    void anUnknownOrEmptyNameFails() {
        assertThatThrownBy(() -> group.next("no-such-service")).isInstanceOf(UnknownHostException.class);
        assertThatThrownBy(() -> group.next("empty")).isInstanceOf(UnknownHostException.class);
    }

    @Test
    void nettyResolvesAnUnresolvedServiceAddressToTheNextReplica() throws Exception {
        AddressResolver<InetSocketAddress> resolver = group.getResolver(ImmediateEventExecutor.INSTANCE);

        InetSocketAddress first = resolver.resolve(InetSocketAddress.createUnresolved("course-service", 8082)).get();
        InetSocketAddress second = resolver.resolve(InetSocketAddress.createUnresolved("course-service", 8082)).get();

        assertThat(first.getAddress().getHostAddress()).isEqualTo("10.0.0.11");
        assertThat(second.getAddress().getHostAddress()).isEqualTo("10.0.0.12");
        assertThat(second.getPort()).isEqualTo(8082);
        assertThat(resolver.resolveAll(InetSocketAddress.createUnresolved("course-service", 8082)).get())
                .extracting(address -> address.getAddress().getHostAddress())
                .containsExactly("10.0.0.11", "10.0.0.12");
    }

    @Test
    void resolveAllStartsWithTheReplicaWhoseTurnItIsAndKeepsTheOthersAsFallback() throws Exception {
        AddressResolver<InetSocketAddress> resolver = group.getResolver(ImmediateEventExecutor.INSTANCE);
        InetSocketAddress identity = InetSocketAddress.createUnresolved("identity-service", 8081);

        assertThat(hosts(resolver.resolveAll(identity).get())).containsExactly("10.0.0.21", "10.0.0.22", "10.0.0.23");
        assertThat(hosts(resolver.resolveAll(identity).get())).containsExactly("10.0.0.22", "10.0.0.23", "10.0.0.21");
        assertThat(hosts(resolver.resolveAll(identity).get())).containsExactly("10.0.0.23", "10.0.0.21", "10.0.0.22");
    }

    @Test
    void reactorNettyConnectsToTheReplicaWhoseTurnItIs() {
        // Two "replicas" of one service: same port, two loopback addresses. Reactor Netty asks for every address
        // and connects to the first, so new connections must alternate between them.
        DisposableServer a = HttpServer.create().host("127.0.0.1").port(0)
                .handle((request, response) -> response.sendString(Mono.just("a"))).bindNow();
        DisposableServer b = HttpServer.create().host("127.0.0.2").port(a.port())
                .handle((request, response) -> response.sendString(Mono.just("b"))).bindNow();
        try {
            ReplicaRotatingResolverGroup replicas = new ReplicaRotatingResolverGroup(
                    host -> addresses("127.0.0.2", "127.0.0.1"));
            HttpClient client = HttpClient.create(ConnectionProvider.newConnection()).resolver(replicas);
            List<String> answers = new ArrayList<>();
            for (int i = 0; i < 4; i++) {
                answers.add(client.get().uri("http://some-service:" + a.port() + "/").responseContent().aggregate()
                        .asString().block(Duration.ofSeconds(5)));
            }

            assertThat(answers).containsExactly("a", "b", "a", "b");
        } finally {
            a.disposeNow();
            b.disposeNow();
        }
    }

    @Test
    void nettyReportsAnUnknownName() {
        AddressResolver<InetSocketAddress> resolver = group.getResolver(ImmediateEventExecutor.INSTANCE);
        InetSocketAddress unknown = InetSocketAddress.createUnresolved("no-such-service", 80);

        assertThatThrownBy(() -> resolver.resolve(unknown).get())
                .isInstanceOf(ExecutionException.class).hasCauseInstanceOf(UnknownHostException.class);
        assertThatThrownBy(() -> resolver.resolveAll(unknown).get())
                .isInstanceOf(ExecutionException.class).hasCauseInstanceOf(UnknownHostException.class);
    }

    @Test
    void theDefaultLookupIsTheJvmResolver() throws Exception {
        assertThat(new ReplicaRotatingResolverGroup().next("127.0.0.1").getHostAddress()).isEqualTo("127.0.0.1");
    }

    private List<String> turns(String host, int count) throws UnknownHostException {
        List<String> picked = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            picked.add(group.next(host).getHostAddress());
        }
        return picked;
    }

    private static List<String> hosts(List<InetSocketAddress> resolved) {
        return resolved.stream().map(address -> address.getAddress().getHostAddress()).toList();
    }

    private static InetAddress[] addresses(String... literals) {
        InetAddress[] addresses = new InetAddress[literals.length];
        for (int i = 0; i < literals.length; i++) {
            try {
                addresses[i] = InetAddress.getByName(literals[i]);
            } catch (UnknownHostException e) {
                throw new IllegalStateException(e);
            }
        }
        return addresses;
    }
}
