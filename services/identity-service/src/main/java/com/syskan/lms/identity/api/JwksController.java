package com.syskan.lms.identity.api;

import java.time.Duration;
import java.util.Map;

import com.syskan.lms.identity.security.JwtKeyProvider;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.ExampleObject;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirements;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The public keys that verify identity-service's tokens (HLD §4.9). Every service and the gateway
 * fetch this to check token signatures; it never contains a private key.
 */
@RestController
@Tag(name = "Keys", description = "Public: the JWKS other services use to verify access tokens")
public class JwksController {

    /** Matches the 5-minute JWKS cache in the HLD (§4.9), so a new key is picked up within 5 minutes. */
    static final Duration CACHE_FOR = Duration.ofMinutes(5);

    private final JwtKeyProvider keys;

    public JwksController(JwtKeyProvider keys) {
        this.keys = keys;
    }

    @GetMapping(path = "/.well-known/jwks.json", produces = MediaType.APPLICATION_JSON_VALUE)
    @PreAuthorize("permitAll()")
    @SecurityRequirements
    @Operation(summary = "JSON Web Key Set (public keys)",
            description = "Public, no token. The current RS256 public key, plus the previous one during a key "
                    + "change. Each key has kty, n, e, kid, alg=RS256 and use=sig. Cache-Control: max-age=300.")
    @ApiResponse(responseCode = "200", description = "The key set",
            content = @Content(examples = @ExampleObject(value = """
                    {"keys":[{"kty":"RSA","e":"AQAB","use":"sig","kid":"pYcD...","alg":"RS256","n":"0vx7..."}]}""")))
    public ResponseEntity<Map<String, Object>> jwks() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(CACHE_FOR).cachePublic())
                .body(keys.publicJwkSet().toJSONObject());
    }
}
