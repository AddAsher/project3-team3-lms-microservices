package com.syskan.lms.identity.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.UncheckedIOException;
import java.nio.file.Path;
import java.security.KeyPair;
import java.security.interfaces.RSAPublicKey;
import java.util.Map;
import java.util.Set;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.jwk.KeyUse;
import com.nimbusds.jose.jwk.RSAKey;
import com.syskan.lms.identity.support.TestKeys;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.mock.env.MockEnvironment;

/** Loading the signing key, the kid, the dev/test fallback and the previous public key. */
@ExtendWith(OutputCaptureExtension.class)
class JwtKeyProviderTest {

    @TempDir
    Path dir;

    @Test
    void loadsAPkcs8KeyAndUsesItsThumbprintAsKid() throws Exception {
        KeyPair pair = TestKeys.newRsaKeyPair();
        Path file = TestKeys.writePrivateKey(dir, pair);

        JwtKeyProvider keys = new JwtKeyProvider(file.toString(), "", Set.of("prod"));

        String thumbprint = new RSAKey.Builder((RSAPublicKey) pair.getPublic()).build()
                .computeThumbprint().toString();
        assertThat(keys.keyId()).isEqualTo(thumbprint);
        assertThat(keys.signingKey().isPrivate()).isTrue();
        assertThat(keys.signingKey().toRSAPublicKey()).isEqualTo(pair.getPublic());
        assertThat(keys.signingKey().getAlgorithm()).isEqualTo(JWSAlgorithm.RS256);
        assertThat(keys.signingKey().getKeyUse()).isEqualTo(KeyUse.SIGNATURE);
        // Same file, same kid.
        assertThat(new JwtKeyProvider(file.toString(), null, Set.of()).keyId()).isEqualTo(thumbprint);
    }

    @Test
    void jwkSetHasPublicPartsOnly() {
        JwtKeyProvider keys = new JwtKeyProvider("", "", Set.of("test"));

        Map<String, Object> json = keys.publicJwkSet().toJSONObject();

        assertThat(json).containsOnlyKeys("keys");
        @SuppressWarnings("unchecked")
        Map<String, Object> key = ((java.util.List<Map<String, Object>>) json.get("keys")).getFirst();
        assertThat(key).containsOnlyKeys("kty", "e", "use", "kid", "alg", "n");
        assertThat(key).containsEntry("kty", "RSA").containsEntry("alg", "RS256").containsEntry("use", "sig")
                .containsEntry("kid", keys.keyId());
    }

    @Test
    void testProfileGeneratesAKeyQuietly(CapturedOutput output) {
        JwtKeyProvider keys = new JwtKeyProvider("", "", Set.of("test"));

        assertThat(keys.signingKey().isPrivate()).isTrue();
        assertThat(output.getAll()).doesNotContain("temporary in-memory RSA key");
    }

    @Test
    void devProfileOrNoProfileGeneratesAKeyWithAWarning(CapturedOutput output) {
        new JwtKeyProvider(dir.resolve("missing.pem").toString(), "", Set.of("dev"));
        assertThat(output.getAll()).contains("No JWT signing key file at").contains("temporary in-memory RSA key");

        new JwtKeyProvider(" ", "", Set.of());
        assertThat(output.getAll()).contains("LMS_JWT_PRIVATE_KEY_PATH is not set");
    }

    @Test
    void otherProfilesFailWithoutAKey() {
        assertThatThrownBy(() -> new JwtKeyProvider("", "", Set.of("stage")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("LMS_JWT_PRIVATE_KEY_PATH is not set")
                .hasMessageContaining("[stage]");
        assertThatThrownBy(() -> new JwtKeyProvider(dir.resolve("nope.pem").toString(), "", Set.of("prod")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("No JWT signing key file at");
    }

    @Test
    void springConstructorReadsTheActiveProfiles() {
        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles("test");

        assertThat(new JwtKeyProvider("", "", environment).keyId()).isNotBlank();
    }

    @Test
    void pkcs1KeyIsRejectedWithTheConversionCommand() {
        Path file = TestKeys.write(dir.resolve("rsa.pem"), TestKeys.pem("RSA PRIVATE KEY", new byte[] {1, 2, 3}));

        assertThatThrownBy(() -> new JwtKeyProvider(file.toString(), "", Set.of("prod")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("PKCS#1")
                .hasMessageContaining("openssl pkcs8 -topk8 -nocrypt");
    }

    @Test
    void otherPemTypesAndBrokenKeysAreRejected() {
        KeyPair pair = TestKeys.newRsaKeyPair();
        Path publicOnly = TestKeys.writePublicKey(dir, pair);
        assertThatThrownBy(() -> new JwtKeyProvider(publicOnly.toString(), "", Set.of("prod")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("is not an unencrypted PKCS#8 PEM private key");

        Path broken = TestKeys.write(dir.resolve("broken.pem"), TestKeys.pem("PRIVATE KEY", new byte[] {1, 2, 3}));
        assertThatThrownBy(() -> new JwtKeyProvider(broken.toString(), "", Set.of("prod")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("is not a valid RSA private key");
    }

    @Test
    void aPemWithoutAnEndLineStillLoads() throws Exception {
        KeyPair pair = TestKeys.newRsaKeyPair();
        String pem = TestKeys.pem("PRIVATE KEY", pair.getPrivate().getEncoded());
        Path file = TestKeys.write(dir.resolve("no-end.pem"), pem.substring(0, pem.indexOf("-----END")));

        assertThat(new JwtKeyProvider(file.toString(), "", Set.of("prod")).signingKey().toRSAPublicKey())
                .isEqualTo(pair.getPublic());
    }

    @Test
    void previousPublicKeyIsPublishedAfterTheCurrentOne() throws Exception {
        KeyPair previous = TestKeys.newRsaKeyPair();
        Path previousFile = TestKeys.writePublicKey(dir, previous);

        JwtKeyProvider keys = new JwtKeyProvider("", previousFile.toString(), Set.of("test"));

        assertThat(keys.publicJwkSet().getKeys()).hasSize(2);
        assertThat(keys.publicJwkSet().getKeys().get(0).getKeyID()).isEqualTo(keys.keyId());
        RSAKey old = (RSAKey) keys.publicJwkSet().getKeys().get(1);
        assertThat(old.isPrivate()).isFalse();
        assertThat(old.toRSAPublicKey()).isEqualTo(previous.getPublic());
    }

    @Test
    void previousKeyEqualToTheCurrentOneIsNotListedTwice() {
        KeyPair pair = TestKeys.newRsaKeyPair();
        Path privateFile = TestKeys.writePrivateKey(dir, pair);
        Path publicFile = TestKeys.writePublicKey(dir, pair);

        JwtKeyProvider keys = new JwtKeyProvider(privateFile.toString(), publicFile.toString(), Set.of("prod"));

        assertThat(keys.publicJwkSet().getKeys()).hasSize(1);
    }

    @Test
    void badPreviousKeysAreRejected() {
        Path notPublic = TestKeys.write(dir.resolve("x.pem"), "hello");
        assertThatThrownBy(() -> new JwtKeyProvider("", notPublic.toString(), Set.of("test")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("is not an X.509 PEM public key");

        Path broken = TestKeys.write(dir.resolve("y.pem"), TestKeys.pem("PUBLIC KEY", new byte[] {1, 2, 3}));
        assertThatThrownBy(() -> new JwtKeyProvider("", broken.toString(), Set.of("test")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("is not a valid RSA public key");

        assertThatThrownBy(() -> new JwtKeyProvider("", dir.resolve("missing.pem").toString(), Set.of("test")))
                .isInstanceOf(UncheckedIOException.class)
                .hasMessageContaining("Cannot read JWT key file");
    }
}
