---
title: "RFC-011: Data Integrity & DTOs (PHP 8.5)"
type: rfc
tags:
  - rfc
  - waffle
aliases: []
---

# RFC-011: Data Integrity & DTOs (PHP 8.5)

**Status:** Shipped in `0.1.0-beta0`: `#[Dto]` controller parameters hydrate from the request body through `waffle`'s `ControllerArgumentResolver`, their property hooks validate, and a validation failure renders as an RFC 7807 422 (`error-handler`). Amended for beta8: §3.1 (corrected 2026-12-06, `[DOC-02]`) and §3.2 (decided 2026-12-05, `[FRZ-01]`). **Components:** `waffle-commons/waffle` (ArgumentResolver), `waffle-commons/utils` (`ValidationException`, since beta8) **Author:** Architect & Security Team **Tags:** php-8.5, property-hooks, validation, dto

## 1. Summary

This RFC introduces the paradigm shift for data validation in Waffle Beta 0. We are abandoning heavy, annotation-based external validator libraries in favor of native PHP 8.5 Property Hooks within Data Transfer Objects (DTOs).

## 2. Motivation

External validators (like Symfony Validator) use reflection heavily and execute _after_ object instantiation, allowing invalid state to exist temporarily. By utilizing PHP 8.5 Property Hooks, we guarantee that a DTO cannot physically be instantiated with invalid data. It is a "Secure by Design" approach with zero performance overhead.

## 3. Technical Specifications

### 3.1 The Waffle Standard DTO

All incoming data (POST payloads, Query params) must be mapped to `readonly` classes. Validation logic lives exclusively inside the `set()` hook.

```
readonly class UserRegistrationDTO {
    public string $email {
        set(string $value) {
            if (!filter_var($value, FILTER_VALIDATE_EMAIL)) {
                throw new ValidationException('Invalid Email Format');
            }
            $this->email = $value;
        }
    }
}
```

*Corrected 2026-12-06 (beta8 `[DOC-02]`):* PHP 8.5 refuses a hooked property in a `readonly` class, so the sample above does not compile. The shipped DTOs are a `final class` whose `public private(set)` properties validate in their `set` hook (the skeleton's `HelloInput`, AGENTS.md §1). The hook still runs during construction, so an invalid instance never exists.

### 3.2 ArgumentResolver Integration

The `ControllerArgumentResolver` will intercept JSON payloads from the PSR-7 request, attempt to hydrate the required DTO, and naturally trigger the Property Hooks. If a `ValidationException` is thrown, it is caught by the `ErrorHandlerMiddleware` to return an RFC 7807 HTTP 422 Unprocessable Entity response.

*Amended 2026-12-05 (beta8 `[FRZ-01]`, BC ledger §10.2 point 8.5 and §10.5):* callers catch `Waffle\Commons\Contracts\Exception\Validation\ValidationExceptionInterface`, never a concrete class. utils' `Waffle\Commons\Utils\Exception\ValidationException` (final, code 422) is the class to throw, and gains an optional `?Throwable $previous`; `waffle`'s and `runtime`'s copies are deprecated in beta8 and removed in RC1, and their throw sites move to utils' class (`data` keeps its own). The 422 response's title becomes "Unprocessable Content", the RFC 9110 name.

## 4. Contributor Guidelines

- **Purity:** Validation logic in hooks must be synchronous and pure (no database calls).
    
- **Exceptions:** Throw specific `ValidationException` instances with clear messages for the end-user API.