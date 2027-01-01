---
title: "RFC-013: Caching System & PSR-6/16"
type: rfc
tags:
  - rfc
  - waffle
aliases: []
---

# RFC-013: Caching System & PSR-6/16

**Status:** Shipped in `0.1.0-beta0`: `ArrayCache`, `FileCache` and `RedisCache` behind PSR-6 and PSR-16, with stampede protection (`StampedeProtectionInterface::compute()`), and `RouteCache` rebuilt on the component. Hardened in `0.1.0-beta1` (JSON instead of `unserialize()`, `0600` files, atomic writes, no `/tmp` fallback); resettable in `0.1.0-beta3`; a `/readyz` check in `0.1.0-beta7` (RFC-023). §3.2's CSRF line did not ship this way: CSRF tokens are stateless HMAC tokens that need no cache (RFC-002, `security`). *Amended 2026-12-05 (beta8 `[FRZ-01]`, BC ledger §10.3, D-042, D-043):* PSR-6 and PSR-16 are the one place where an external standard keeps `mixed` in contracts; `compute()` returns `string|int|float|bool|array|null`; `Cache\Constant::DEFAULT_TTL` is deprecated (nothing applies it), and RC1 removes it. **Components:** `waffle-commons/cache` **Author:** Core Architect **Tags:** psr-6, psr-16, caching, performance

## 1. Summary

This RFC introduces the caching mechanism for Waffle, adhering to standard PSR-6 (Cache Interfaces) and PSR-16 (Simple Cache).

## 2. Motivation

High-performance frameworks rely heavily on caching for route definitions, container configurations, and business data. Given Waffle's FrankenPHP worker mode, the caching layer must be concurrent-safe and capable of leveraging memory efficiently without causing leaks across requests.

## 3. Technical Specifications

### 3.1 Implementations

The component will provide multiple adapters:

- **ArrayCache (Memory):** Extremely fast, valid only for the lifespan of the worker.
    
- **FileCache:** Persistent across restarts, strictly requiring secure directory permissions (Fixing the `/tmp` RCE vulnerability identified in earlier alphas).
    
- **RedisCache:** The primary target for production deployments (Sentinel), allowing distributed state.
    

### 3.2 Framework Integration

- The `RouteCache` will be refactored to utilize this component instead of raw `include/require` logic.
    
- Security tokens (e.g., CSRF implementation) will rely on the `CacheInterface` for stateless validation across workers.
    

## 4. Contributor Guidelines

- **Atomic Operations:** Caching mechanisms must be atomic. Avoid race conditions when multiple workers attempt to warm up the cache simultaneously (implement Cache Stampede protection).
    
- **Graceful Degradation:** If the cache backend (e.g., Redis) is unavailable, the application should throw a specific infrastructure exception, or fallback gracefully depending on the data criticality.