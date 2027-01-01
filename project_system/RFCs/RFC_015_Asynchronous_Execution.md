---
title: "RFC-015: Asynchronous Execution & Parallelism"
type: rfc
tags:
  - rfc
  - waffle
aliases: []
---

# RFC-015: Asynchronous Execution & Parallelism

**Status:** Shipped in part. Finish-request deferral (`[ASYNC-01]`) and concurrent HTTP fan-out (`[ASYNC-02]`) shipped in `0.1.0-beta5`, and background processing (§3.2: `waffle-commons/queue`, `[QUEUE-01..03]`) in `0.1.0-beta7`. The deferral is a go for v1.0, decided 2026-12-05 (`[SPK-01]`): its throughput cost is measured before the beta8 tag, and its budget is the existing task count (by default 64 tasks a request in all, over at most 8 drain rounds). §3.3 (the Mercure hub wrapper) is not in v1.0: the reactive broadcast spike (`[REACTIVE-01]`) is a no-go, decided 2026-12-05 (`[SPK-02]`), and a hub-tested design is a 1.1 candidate (`Roadmap_Post_v1.md` §2). **Components:** `waffle-commons/async`, `waffle-commons/queue`, `waffle-commons/http-client` (the fan-out) **Author:** Core Architect **Tags:** fibers, frankenphp, mercure, async

## 1. Summary

This RFC details how Waffle will handle non-blocking operations and background tasks, fully exploiting PHP 8.1+ Fibers and FrankenPHP's native capabilities.

## 2. Motivation

Waiting for third-party APIs or heavy I/O operations blocks the worker. True performance requires asynchronous execution.

## 3. Technical Specifications

### 3.1 Fiber Integration

The component will provide a high-level abstraction over PHP Fibers, allowing developers to execute multiple HTTP outgoing requests or DB queries concurrently without writing complex callback hell.

### 3.2 Task Runner

A built-in mechanism to dispatch tasks to a background thread or a separate worker pool, avoiding the immediate need for complex message brokers (like RabbitMQ) for simple background jobs (e.g., sending emails).

### 3.3 Mercure Hub Wrapper

Seamless integration with the Mercure Hub (which is embedded natively in FrankenPHP) to allow real-time Server-Sent Events (SSE) push notifications out-of-the-box.

## 4. Contributor Guidelines

- **State Isolation:** Fibers run in the same memory space. Be extremely cautious about modifying global or shared state within an asynchronous block.
    
- **Timeout Management:** Every async operation MUST have a strict timeout to prevent zombie fibers from permanently hanging a worker.