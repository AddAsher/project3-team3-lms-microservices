package com.syskan.lms.identity.config;

import java.time.Clock;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

/** identity-service beans: the clock (replaceable in tests), BCrypt and the login policy. */
@Configuration
@EnableConfigurationProperties(AuthProperties.class)
public class IdentityConfig {

    /** BCrypt strength 10, the same as P2, so the seed users' hash still matches (HLD allows cost 12). */
    public static final int BCRYPT_STRENGTH = 10;

    @Bean
    Clock clock() {
        return Clock.systemUTC();
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder(BCRYPT_STRENGTH);
    }
}
