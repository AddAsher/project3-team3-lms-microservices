package com.syskan.lms.gateway.ratelimit;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The addresses whose {@code X-Forwarded-For} the gateway believes ({@code LMS_TRUSTED_PROXIES}). Each entry is
 * an exact address ({@code 10.0.0.5}, IPv4 or IPv6, compared as text) or an IPv4 range in CIDR form
 * ({@code 10.89.0.0/24}: the edge proxy's network in HA mode, D-18, where its address is not fixed).
 *
 * <p>Addresses are parsed by hand, never with {@code InetAddress.getByName}: an X-Forwarded-For entry is
 * client-controlled, and a host name there must not trigger a DNS lookup. Anything that is not an IPv4
 * literal simply doesn't fall in a range.
 */
final class TrustedProxies {

    private static final Pattern IPV4 = Pattern.compile("(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})");

    private final Set<String> exact = new HashSet<>();
    private final List<long[]> ranges = new ArrayList<>();

    /** @throws IllegalArgumentException for a malformed CIDR entry (the gateway then fails to start) */
    TrustedProxies(Collection<String> entries) {
        for (String entry : entries) {
            int slash = entry.indexOf('/');
            if (slash < 0) {
                exact.add(entry);
                continue;
            }
            long network = ipv4(entry.substring(0, slash));
            int prefix = prefix(entry.substring(slash + 1));
            if (network < 0 || prefix < 0) {
                throw new IllegalArgumentException("Not an IPv4 CIDR range in LMS_TRUSTED_PROXIES: '" + entry + "'");
            }
            long mask = prefix == 0 ? 0 : (0xFFFFFFFFL << (32 - prefix)) & 0xFFFFFFFFL;
            ranges.add(new long[] {network & mask, mask});
        }
    }

    boolean contains(String address) {
        if (exact.contains(address)) {
            return true;
        }
        long ip = ipv4(address);
        if (ip < 0) {
            return false;
        }
        for (long[] range : ranges) {
            if ((ip & range[1]) == range[0]) {
                return true;
            }
        }
        return false;
    }

    /** The address as an unsigned 32-bit number, or -1 if it isn't a dotted IPv4 literal. */
    static long ipv4(String text) {
        Matcher matcher = IPV4.matcher(text);
        if (!matcher.matches()) {
            return -1;
        }
        long value = 0;
        for (int i = 1; i <= 4; i++) {
            int octet = Integer.parseInt(matcher.group(i));
            if (octet > 255) {
                return -1;
            }
            value = (value << 8) | octet;
        }
        return value;
    }

    private static int prefix(String text) {
        if (!text.matches("\\d{1,2}")) {
            return -1;
        }
        int prefix = Integer.parseInt(text);
        return prefix <= 32 ? prefix : -1;
    }
}
