---
title: "RFC-008: Routing Engine"
type: rfc
tags:
  - rfc
  - waffle
aliases: []
---

# RFC-008: Routing Engine

**Status:** Implemented (Alpha 4) **Components:** `waffle-commons/routing` **Author:** Core Architect **Tags:** attributes, dispatching

## 1. Summary

This RFC covers the Routing component. Waffle utilizes PHP 8 Attributes to map URLs to controller methods natively.

## 2. Motivation

Centralized routing files (like `routes.yaml`) create cognitive distance between the URL definition and the actual logic. Attribute-based routing keeps the context tightly coupled to the controller.

## 3. Technical Specifications

### 3.1 The `#[Route]` Attribute

Supports dynamic parameters, HTTP methods restriction, and naming.

```
#[Route(path: '/api/users/{id}', name: 'user_show', methods: ['GET'])]
```

### 3.2 Discovery & Caching

The `RouteDiscoverer` scans the controller directory defined in the configuration. To maintain sub-millisecond performance, routes are compiled into an optimized `RouteCache` file (PHP array). In Alpha 5/6, cache generation must be strictly protected against RCE (do not fallback to `/tmp` if the application cache directory is unavailable).

### 3.3 Amendments, `0.1.0-beta8`

- **The class carries `#[Route]` too.** Its path and its name prefix those of its methods. A method that carries the
  attribute in a class that does not stops the boot (`MissingClassRouteException`, decided 2026-12-28): the route used to
  be ignored without a word. Two handlers for the same path and HTTP method stop it as well (`DuplicateRouteException`).
- **No route cache.** §3.2 describes a cache file that no longer exists: each worker reads its routes from the code at
  boot and keeps them in memory, as a trie.

## 4. Contributor Guidelines

- **Strict Method Typing:** Always define allowed HTTP methods. Do not create catch-all routes.
    
- **Controller Purity:** Controllers should remain thin. Defer heavy logic to injected services.