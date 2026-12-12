package com.syskan.lms.identity.security;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.interfaces.RSAPrivateCrtKey;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.RSAPublicKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Set;

import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.jwk.JWK;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.KeyUse;
import com.nimbusds.jose.jwk.RSAKey;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * The RSA key that signs access tokens (HLD §4.9), and the public keys published as the JWKS.
 *
 * <ul>
 *   <li>The private key is a PKCS#8 PEM file ({@code -----BEGIN PRIVATE KEY-----}) at
 *       {@code LMS_JWT_PRIVATE_KEY_PATH}; compose mounts it as the secret {@code /run/secrets/jwt_private.pem}.
 *       The public key is derived from it.</li>
 *   <li>{@code kid} is the RFC 7638 JWK thumbprint of the public key: stable for the same key.</li>
 *   <li>No key file: the dev profile (or no profile, e.g. an IDE run) makes a temporary in-memory key and
 *       logs a warning; the test profile does the same quietly; every other profile (stage, prod) fails at
 *       startup.</li>
 *   <li>An optional previous public key ({@code LMS_JWT_PREVIOUS_PUBLIC_KEY_PATH}, X.509 PEM
 *       {@code -----BEGIN PUBLIC KEY-----}) is also published, so tokens signed before a key change stay
 *       valid until they expire.</li>
 * </ul>
 */
@Component
public class JwtKeyProvider {

    private static final Logger log = LoggerFactory.getLogger(JwtKeyProvider.class);

    private final RSAKey signingKey;
    private final RSAKey previousPublicKey;

    @Autowired
    public JwtKeyProvider(@Value("${lms.jwt.private-key-path:}") String privateKeyPath,
            @Value("${lms.jwt.previous-public-key-path:}") String previousPublicKeyPath, Environment environment) {
        this(privateKeyPath, previousPublicKeyPath, Set.of(environment.getActiveProfiles()));
    }

    JwtKeyProvider(String privateKeyPath, String previousPublicKeyPath, Set<String> activeProfiles) {
        this.signingKey = loadOrGenerate(privateKeyPath, activeProfiles);
        this.previousPublicKey = hasText(previousPublicKeyPath)
                ? toJwk(readPublicKey(Path.of(previousPublicKeyPath)), null)
                : null;
    }

    /** The current key, with its private part: only {@code TokenService} signs with it. */
    public RSAKey signingKey() {
        return signingKey;
    }

    public String keyId() {
        return signingKey.getKeyID();
    }

    /** Public keys only: the current one, then the previous one if it is set and different. */
    public JWKSet publicJwkSet() {
        List<JWK> keys = new ArrayList<>();
        keys.add(signingKey.toPublicJWK());
        if (previousPublicKey != null && !previousPublicKey.getKeyID().equals(signingKey.getKeyID())) {
            keys.add(previousPublicKey);
        }
        return new JWKSet(keys);
    }

    private static RSAKey loadOrGenerate(String privateKeyPath, Set<String> activeProfiles) {
        if (hasText(privateKeyPath) && Files.isRegularFile(Path.of(privateKeyPath))) {
            RSAPrivateCrtKey privateKey = readPrivateKey(Path.of(privateKeyPath));
            RSAKey key = toJwk(publicKeyOf(privateKey), privateKey);
            log.info("JWT signing key loaded from {} (kid {})", privateKeyPath, key.getKeyID());
            return key;
        }
        String missing = hasText(privateKeyPath)
                ? "No JWT signing key file at " + privateKeyPath
                : "LMS_JWT_PRIVATE_KEY_PATH is not set";
        if (activeProfiles.contains("test")) {
            return generate();
        }
        if (activeProfiles.isEmpty() || activeProfiles.contains("dev")) {
            RSAKey key = generate();
            log.warn("{}: using a temporary in-memory RSA key (kid {}). Tokens stop working after a restart. "
                    + "Run '.\\scripts\\lms.ps1 up' to create secrets/jwt_private.pem.", missing, key.getKeyID());
            return key;
        }
        throw new IllegalStateException(missing + ". Profiles " + activeProfiles + " need a real signing key: "
                + "set LMS_JWT_PRIVATE_KEY_PATH to an RSA private key in PKCS#8 PEM format "
                + "(see services/identity-service/README.md, 'Keys').");
    }

    static RSAPrivateCrtKey readPrivateKey(Path path) {
        String pem = read(path);
        if (pem.contains("-----BEGIN RSA PRIVATE KEY-----")) {
            throw new IllegalStateException("JWT signing key " + path + " is PKCS#1 ('BEGIN RSA PRIVATE KEY'). "
                    + "Convert it to PKCS#8: openssl pkcs8 -topk8 -nocrypt -in old.pem -out jwt_private.pem");
        }
        if (!pem.contains("-----BEGIN PRIVATE KEY-----")) {
            throw new IllegalStateException("JWT signing key " + path
                    + " is not an unencrypted PKCS#8 PEM private key ('-----BEGIN PRIVATE KEY-----')");
        }
        try {
            KeyFactory factory = KeyFactory.getInstance("RSA");
            return (RSAPrivateCrtKey) factory.generatePrivate(new PKCS8EncodedKeySpec(der(pem, "PRIVATE KEY")));
        } catch (GeneralSecurityException | IllegalArgumentException | ClassCastException ex) {
            throw new IllegalStateException("JWT signing key " + path + " is not a valid RSA private key", ex);
        }
    }

    static RSAPublicKey readPublicKey(Path path) {
        String pem = read(path);
        if (!pem.contains("-----BEGIN PUBLIC KEY-----")) {
            throw new IllegalStateException("Previous JWT public key " + path
                    + " is not an X.509 PEM public key ('-----BEGIN PUBLIC KEY-----')");
        }
        try {
            return (RSAPublicKey) KeyFactory.getInstance("RSA")
                    .generatePublic(new X509EncodedKeySpec(der(pem, "PUBLIC KEY")));
        } catch (GeneralSecurityException | IllegalArgumentException | ClassCastException ex) {
            throw new IllegalStateException("Previous JWT public key " + path + " is not a valid RSA public key", ex);
        }
    }

    private static RSAPublicKey publicKeyOf(RSAPrivateCrtKey privateKey) {
        try {
            return (RSAPublicKey) KeyFactory.getInstance("RSA")
                    .generatePublic(new RSAPublicKeySpec(privateKey.getModulus(), privateKey.getPublicExponent()));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Cannot derive the JWT public key", ex);
        }
    }

    private static RSAKey generate() {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
            generator.initialize(2048);
            KeyPair pair = generator.generateKeyPair();
            return toJwk((RSAPublicKey) pair.getPublic(), (RSAPrivateKey) pair.getPrivate());
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Cannot generate a temporary JWT key", ex);
        }
    }

    /** RS256 signing JWK whose {@code kid} is the RFC 7638 thumbprint of the public key. */
    private static RSAKey toJwk(RSAPublicKey publicKey, RSAPrivateKey privateKey) {
        try {
            return new RSAKey.Builder(publicKey)
                    .privateKey(privateKey)
                    .keyUse(KeyUse.SIGNATURE)
                    .algorithm(JWSAlgorithm.RS256)
                    .keyIDFromThumbprint()
                    .build();
        } catch (JOSEException ex) {
            throw new IllegalStateException("Cannot compute the JWT key id", ex);
        }
    }

    private static byte[] der(String pem, String type) {
        String body = pem.substring(pem.indexOf("-----BEGIN " + type + "-----") + ("-----BEGIN " + type + "-----").length());
        int end = body.indexOf("-----END " + type + "-----");
        return Base64.getMimeDecoder().decode(end < 0 ? body : body.substring(0, end));
    }

    private static String read(Path path) {
        try {
            return Files.readString(path, StandardCharsets.US_ASCII);
        } catch (IOException ex) {
            throw new UncheckedIOException("Cannot read JWT key file " + path, ex);
        }
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }
}
