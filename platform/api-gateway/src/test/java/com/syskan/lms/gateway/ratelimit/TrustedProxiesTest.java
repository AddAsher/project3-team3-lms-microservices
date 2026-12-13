package com.syskan.lms.gateway.ratelimit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** Exact addresses and IPv4 CIDR ranges (the HA edge network), never a DNS lookup. */
class TrustedProxiesTest {

    @Test
    void exactAddressesMatchAsText() {
        TrustedProxies proxies = new TrustedProxies(List.of("10.0.0.5", "fd00::1"));

        assertThat(proxies.contains("10.0.0.5")).isTrue();
        assertThat(proxies.contains("fd00::1")).isTrue();
        assertThat(proxies.contains("10.0.0.6")).isFalse();
    }

    @Test
    void cidrRangesMatchEveryAddressInside() {
        TrustedProxies proxies = new TrustedProxies(List.of("10.89.0.0/24", "192.168.7.9/32"));

        assertThat(proxies.contains("10.89.0.2")).isTrue();
        assertThat(proxies.contains("10.89.0.255")).isTrue();
        assertThat(proxies.contains("10.89.1.2")).isFalse();
        assertThat(proxies.contains("192.168.7.9")).isTrue();
        assertThat(proxies.contains("192.168.7.10")).isFalse();
    }

    @Test
    void aSlashZeroRangeTrustsEveryIpv4Address() {
        assertThat(new TrustedProxies(List.of("0.0.0.0/0")).contains("203.0.113.7")).isTrue();
    }

    @Test
    void notAnIpv4LiteralIsNeverInARange() {
        TrustedProxies proxies = new TrustedProxies(List.of("10.0.0.0/8"));

        assertThat(proxies.contains("evil.example")).isFalse();
        assertThat(proxies.contains("10.0.0.300")).isFalse();
        assertThat(proxies.contains("fd00::1")).isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {"10.89.0.0/33", "10.89.0.0/x", "edge/24", "10.89.0.0/", "10.89.0.256/24"})
    void aMalformedRangeIsRejectedAtStartup(String entry) {
        assertThatIllegalArgumentException().isThrownBy(() -> new TrustedProxies(List.of(entry)))
                .withMessageContaining(entry);
    }

    @Test
    void ipv4ParsesDottedLiteralsOnly() {
        assertThat(TrustedProxies.ipv4("1.2.3.4")).isEqualTo(0x01020304L);
        assertThat(TrustedProxies.ipv4("255.255.255.255")).isEqualTo(0xFFFFFFFFL);
        assertThat(TrustedProxies.ipv4("1.2.3")).isEqualTo(-1);
    }
}
