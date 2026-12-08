package com.axion.hidroponia.config;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.util.Date;

@Service
public class JwtService {

    private final SecretKey key;

    public JwtService(@Value("${axion.security.jwt-secret}") String secret) {
        byte[] bytes = secret.getBytes(StandardCharsets.UTF_8);
        if (bytes.length < 32) {
            try {
                bytes = java.security.MessageDigest.getInstance("SHA-256").digest(bytes);
            } catch (java.security.NoSuchAlgorithmException e) {
                throw new IllegalStateException("SHA-256 no disponible para derivar clave JWT", e);
            }
        }
        this.key = Keys.hmacShaKeyFor(bytes);
    }

    public String generarToken(String correo, Integer tokenVersion) {
        long now = System.currentTimeMillis();
        return Jwts.builder()
                .subject(correo)
                .claim("rol", "ROLE_ADMIN")
                .claim("ver", tokenVersion)
                .issuedAt(new Date(now))
                .signWith(key)
                .compact();
    }

    public Claims parsearClaims(String token) {
        return Jwts.parser()
                .verifyWith(key)
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }

    public long getExpirationSec() {
        return 0L;
    }
}
