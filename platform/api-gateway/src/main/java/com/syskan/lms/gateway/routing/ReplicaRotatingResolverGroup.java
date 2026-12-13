package com.syskan.lms.gateway.routing;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.atomic.AtomicInteger;

import io.netty.resolver.AddressResolver;
import io.netty.resolver.AddressResolverGroup;
import io.netty.resolver.InetNameResolver;
import io.netty.resolver.InetSocketAddressResolver;
import io.netty.util.concurrent.EventExecutor;
import io.netty.util.concurrent.Promise;

/**
 * How the gateway picks a service replica for a new connection (P3-HA-001, ASSUMPTIONS D-18).
 * <ul>
 * <li>The service name is looked up with the JVM's resolver: Docker's DNS, which returns one address per
 *     replica, kept 5 seconds by the JVM (D-04). A replica that is killed or added shows up within 5 s.</li>
 * <li>The replicas are taken in turn (A, B, A, B...), sorted by address so the turn doesn't depend on the order
 *     Docker's DNS returned them. So connections spread over the replicas, and a retry after a failed connection
 *     (the {@code Retry} filter) goes to the next replica instead of the same dead one.</li>
 * <li>IPv4 addresses are preferred when a name has both (as Netty's own resolvers do).</li>
 * </ul>
 * Reactor Netty's default resolver would keep a DNS answer as long as its TTL (600 s for Docker's DNS) and
 * always connect to the first address, so a replica added by {@code --scale} would get nothing for 10 minutes.
 * Reactor Netty connects to the first address that {@code resolveAll} returns, so that list starts with the
 * replica whose turn it is ({@link #inTurn}); the others follow as the fallback if the connection fails.
 */
public final class ReplicaRotatingResolverGroup extends AddressResolverGroup<InetSocketAddress> {

    /** Every address of a host name ({@link InetAddress#getAllByName} in production). */
    @FunctionalInterface
    interface Lookup {
        InetAddress[] allByName(String host) throws UnknownHostException;
    }

    private static final Comparator<InetAddress> BY_ADDRESS =
            (a, b) -> Arrays.compareUnsigned(a.getAddress(), b.getAddress());

    private final Lookup lookup;
    private final ConcurrentMap<String, AtomicInteger> turns = new ConcurrentHashMap<>();

    public ReplicaRotatingResolverGroup() {
        this(InetAddress::getAllByName);
    }

    ReplicaRotatingResolverGroup(Lookup lookup) {
        this.lookup = lookup;
    }

    @Override
    protected AddressResolver<InetSocketAddress> newResolver(EventExecutor executor) {
        return new InetSocketAddressResolver(executor, new RotatingNameResolver(executor));
    }

    /** The address of the replica whose turn it is for this host. */
    InetAddress next(String host) throws UnknownHostException {
        return inTurn(host).get(0);
    }

    /**
     * All the host's replicas, starting with the one whose turn it is, then the others in order. Reactor Netty asks
     * for all addresses ({@code resolveAll}), connects to the first and tries the next ones only if that fails, so
     * the first one is the replica that gets the connection and the rest are the fallback.
     */
    List<InetAddress> inTurn(String host) throws UnknownHostException {
        List<InetAddress> replicas = replicas(host);
        int start = Math.floorMod(turns.computeIfAbsent(host, name -> new AtomicInteger()).getAndIncrement(),
                replicas.size());
        List<InetAddress> ordered = new ArrayList<>(replicas.size());
        ordered.addAll(replicas.subList(start, replicas.size()));
        ordered.addAll(replicas.subList(0, start));
        return ordered;
    }

    /** The host's addresses, sorted; only the IPv4 ones if there are any. */
    List<InetAddress> replicas(String host) throws UnknownHostException {
        InetAddress[] all = lookup.allByName(host);
        if (all == null || all.length == 0) {
            throw new UnknownHostException(host);
        }
        List<InetAddress> ipv4 = Arrays.stream(all).filter(Inet4Address.class::isInstance).sorted(BY_ADDRESS).toList();
        return ipv4.isEmpty() ? Arrays.stream(all).sorted(BY_ADDRESS).toList() : ipv4;
    }

    private final class RotatingNameResolver extends InetNameResolver {

        RotatingNameResolver(EventExecutor executor) {
            super(executor);
        }

        @Override
        protected void doResolve(String host, Promise<InetAddress> promise) {
            try {
                promise.setSuccess(next(host));
            } catch (UnknownHostException e) {
                promise.setFailure(e);
            }
        }

        @Override
        protected void doResolveAll(String host, Promise<List<InetAddress>> promise) {
            try {
                promise.setSuccess(inTurn(host));
            } catch (UnknownHostException e) {
                promise.setFailure(e);
            }
        }
    }
}
