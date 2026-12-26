package com.syskan.lms.gateway.routing;

import com.syskan.lms.gateway.GatewayErrorWriter;
import org.springframework.cloud.gateway.filter.GatewayFilter;
import org.springframework.cloud.gateway.filter.OrderedGatewayFilter;
import org.springframework.cloud.gateway.filter.factory.AbstractGatewayFilterFactory;
import org.springframework.core.Ordered;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.util.unit.DataSize;

/**
 * Route filter {@code MaxContentLength}: refuses a request whose {@code Content-Length} is over {@code max-size}
 * with 413 and the gateway's normal error body. Spring's own {@code RequestSize} filter answers with an empty
 * body. Only the header is checked, so a service that stores uploads must still count the bytes itself.
 */
@Component
public class MaxContentLengthGatewayFilterFactory
        extends AbstractGatewayFilterFactory<MaxContentLengthGatewayFilterFactory.Config> {

    /**
     * The {@code Retry} default filter makes Spring read the whole body into memory first
     * ({@code AdaptCachedBodyGlobalFilter}, {@code HIGHEST_PRECEDENCE + 1000}). Refuse a large one before that.
     */
    static final int BEFORE_BODY_CACHING = Ordered.HIGHEST_PRECEDENCE + 500;

    /** The largest body allowed, and the error a larger one gets. */
    public record Config(DataSize maxSize, String code, String message) {
    }

    private final GatewayErrorWriter errors;

    public MaxContentLengthGatewayFilterFactory(GatewayErrorWriter errors) {
        super(Config.class);
        this.errors = errors;
    }

    @Override
    public GatewayFilter apply(Config config) {
        return new OrderedGatewayFilter((exchange, chain) -> {
            if (exchange.getRequest().getHeaders().getContentLength() > config.maxSize().toBytes()) {
                return errors.write(exchange, HttpStatus.CONTENT_TOO_LARGE, config.code(), config.message());
            }
            return chain.filter(exchange);
        }, BEFORE_BODY_CACHING);
    }
}
