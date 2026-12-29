#!/usr/bin/env python3
"""scripts/docs-coverage.py — what the documentation covers, and what it says that the code no longer does.

Reads documentation/ and the components' src/ (text only: no PHP, no container), and reports:

  matrix      the components without a row in the matrix of documentation/reference/index.md, the rows without a
              reference page, the pages the index does not link, and the components the architecture page leaves out;
  types       each public type (class, interface, enum, trait) that no reference page names in code. A type is public
              unless its docblock says @internal; a @deprecated one is left out, since 1.0.0-RC1 removes it;
  names       each `Waffle\\…` name, `Type::member` and named argument of a constructor or an attribute that the code
              does not have;
  signatures  each signature a reference page gives, `name(type $parameter = default): type`, that does not match the
              method: the same parameters in the same order, or some of them in that order when the page writes `…`,
              with the same types, defaults and return type wherever the page gives them. A page may be more precise
              than PHP (`list<string>` for `array`) and give a constant's value instead of its name. The method
              is that of the class the block declares, else of the last one its paragraph or table row names before
              it, else of the one the heading above names, else any method of that name;
  commands    each `wfl …` and `bin/waffle …` a page writes that is no command, and each command no reference page
              names;
  links       each relative link or anchor that leads nowhere, and each link that leaves the repository: it works in
              the umbrella checkout and breaks for a reader of the documentation alone.

Also printed, and never a failure: the pages whose stamp names another version than the current one, and those
without a stamp. A stamp is a header, "> **Release:** `X`", or a closing line, "Verified for Waffle Framework X". It
moves once its page has been followed again, which no script can do.

A changelog is history: only its links are checked. A page that must name something gone (an upgrade guide) says so
with `<!-- docs-coverage: ignore Name, Type::member -->`, on a line of its own; an entry nothing needs is reported.

Usage:   scripts/docs-coverage.py [--version X] [--all] [check…]
           check…       run these only: matrix, types, names, signatures, commands, links
           --version X  the current version (default: the one of the umbrella's branch, `pre-release/<version>`)
           --all        list every finding (default: the first 15 of each check)
Exit:    0 when nothing is reported; 1 otherwise; 2 on bad usage.
"""
from __future__ import annotations

import argparse
import dataclasses
import os
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(os.environ.get("WFL_DOCS_ROOT") or pathlib.Path(__file__).resolve().parent.parent)
QUADRANTS = ("tutorials", "how-to", "reference", "explanation")
CHECKS = ("matrix", "types", "names", "signatures", "commands", "links")
ARCHITECTURE = "explanation/architecture.md"
INDEX = "reference/index.md"
# These ship no code to document: templates, the course and the documentation itself.
NOT_DOCUMENTED = {"component-template", "documentation", "academy", "skeleton", "workspace"}
SHOWN = 15
# What `serializer:compile` and, until 1.0.0-RC1, `container:compile` write: no source file declares these.
GENERATED = "Waffle\\Generated"

COMMENT_OR_STRING = re.compile(
    r"/\*.*?\*/|//[^\n]*|#(?!\[)[^\n]*|'(?:[^'\\]|\\.)*'|\"(?:[^\"\\]|\\.)*\"|<<<\s*(['\"]?)(\w+)\1.*?^\s*\2\b",
    re.DOTALL | re.MULTILINE,
)
NAMESPACE = re.compile(r"^namespace\s+([\w\\]+)\s*;", re.MULTILINE)
IMPORT = re.compile(r"^use\s+(?!function\b|const\b)([\w\\]+)(?:\s+as\s+(\w+))?\s*;", re.MULTILINE)
DECLARATION = re.compile(
    r"^(?:(?:final|abstract|readonly)\s+)*(?:class|interface|enum|trait)\s+(\w+)([^{]*)\{", re.MULTILINE
)
CONSTANT = re.compile(r"\bconst\s+(?:[\w\\|?]+\s+)?(\w+)\s*=\s*")
ATTRIBUTE = re.compile(r"#\[(?:[^\[\]]|\[[^\[\]]*\])*\]")
MODIFIER = re.compile(r"^(?:(?:public|protected|private|readonly|final)(?:\(set\))?\s+)+")
CASE = re.compile(r"^\s*case\s+(\w+)\s*[;=]", re.MULTILINE)
PROPERTY = re.compile(r"\b(?:public|protected|private|readonly|static|var)(?:\(set\))?\s+[^;(){}=]*?\$(\w+)")
METHOD = re.compile(r"\bfunction\s+&?(\w+)\s*\(")
TRAIT_USE = re.compile(r"^\s+use\s+([\w\\,\s]+)[;{]", re.MULTILINE)

FENCE = re.compile(r"^[ \t]*(```|~~~)[^\n]*\n(.*?)^[ \t]*\1[ \t]*$", re.DOTALL | re.MULTILINE)
SPAN = re.compile(r"(?<!`)(`+)(?!`)((?:(?!\n\s*\n).)+?)(?<!`)\1(?!`)", re.DOTALL)
QUALIFIED = re.compile(r"(?<![\w\\$/])\\?(Waffle(?:\\{1,2}\w+)+)")
MEMBER = re.compile(r"(?<![\w\\$])\\?((?:\w+\\{1,2})*[A-Z]\w*)::(\$?\w+)")
CONSTRUCTION = re.compile(r"(?:\bnew\s+|#\[)\\?((?:\w+\\)*[A-Z]\w*)\(")
NAMED = re.compile(r"^\s*(\w+)\s*:(?!:)")
SIGNATURE = re.compile(r"(?<![\w$>:\\])(?:function\s+)?(\w+)\(")
PARAMETER = re.compile(r"\$(\w+)")
LINK = re.compile(r"(?<!!)\[(?:[^\[\]]|\[[^\[\]]*\])*\]\(\s*<?([^)\s>]+)>?(?:\s+\"[^\"]*\")?\s*\)")
HEADING = re.compile(r"^#{1,6}\s+(.*?)\s*#*\s*$", re.MULTILINE)
ANCHOR = re.compile(r"<a\s+(?:id|name)=\"([^\"]+)\"")
# The labels of the CLI's dispatcher, and the name a console command's class returns or holds in a constant.
DISPATCH = re.compile(r"^    ([a-z][\w:-]*)(?:\|[^)\n]*)?\)", re.MULTILINE)
COMMAND = re.compile(r"(?:\breturn|=)\s*'([a-z]+(?::[a-z-]+)+)'\s*;")
# A console command's name has a colon: without one, the word after `bin/waffle` is a sentence going on.
CALLED = re.compile(r"(?<![\w-])(?:(wfl)\s+([a-z][\w:-]*)|(bin/waffle)\s+([a-z][\w-]*:[\w:-]+))")
STAMP = re.compile(r"(?:^> \*\*Release:\*\* `|Verified for Waffle Framework )(\d[\w.-]*\w)", re.MULTILINE)
IGNORE = re.compile(r"^<!-- docs-coverage: ignore (.+?) -->$", re.MULTILINE)


@dataclasses.dataclass(frozen=True)
class Parameter:
    name: str
    type: str
    default: str


@dataclasses.dataclass(frozen=True)
class Method:
    parameters: tuple[Parameter, ...]
    returns: str

    @property
    def names(self) -> tuple[str, ...]:
        return tuple(one.name for one in self.parameters)


@dataclasses.dataclass(frozen=True)
class Type:
    """One type of the code: what a page may say about it."""

    name: str
    state: str
    parents: tuple[str, ...]
    members: frozenset[str]
    constants: dict[str, str]
    methods: dict[str, Method]

    @property
    def short(self) -> str:
        return self.name.rsplit("\\", 1)[1]


def blank(match: re.Match[str]) -> str:
    """The same length, so positions in the masked code are positions in the code."""
    return re.sub(r"[^\n]", " ", match[0])


def uncommented(block: str) -> str:
    """The same block without its comments; a string keeps its own (`'php://stderr'`)."""
    return COMMENT_OR_STRING.sub(lambda match: match[0] if match[0][0] in "'\"<" else blank(match), block)


def closing(text: str, start: int) -> int:
    """The index of the bracket that closes the one at `start`, or -1."""
    depth = 0
    for index in range(start, len(text)):
        if text[index] in "([{":
            depth += 1
        elif text[index] in ")]}":
            depth -= 1
            if depth == 0:
                return index
    return -1


def arguments(text: str) -> list[str]:
    """A list split on its own commas, not on those inside brackets, strings or generics (`array<string, int>`)."""
    parts, depth, generics, current, quote = [], 0, 0, "", ""
    for index, char in enumerate(text):
        if quote:
            quote = "" if char == quote and text[index - 1] != "\\" else quote
        elif char in "'\"":
            quote = char
        elif char in "([{":
            depth += 1
        elif char in ")]}":
            depth -= 1
        elif re.match(r"\w<[\w\\?]", text[max(index - 1, 0) : index + 2]):
            generics += 1
        elif char == ">" and generics and text[index - 1] not in "-=":
            generics -= 1
        elif char == "," and depth <= 0 and generics == 0:
            parts.append(current)
            current = ""
            continue
        current += char
    return [part.strip() for part in [*parts, current] if part.strip()]


def outside(text: str, wanted: str, start: int = 0) -> int:
    """The index of the first of `wanted` outside brackets and strings, or the length of the text."""
    depth, quote = 0, ""
    for index in range(start, len(text)):
        char = text[index]
        if quote:
            quote = "" if char == quote and text[index - 1] != "\\" else quote
        elif depth == 0 and char in wanted:
            return index
        elif char in "'\"":
            quote = char
        elif char in "([{":
            depth += 1
        elif char in ")]}":
            depth -= 1
    return len(text)


def parameters(text: str) -> tuple[Parameter, ...]:
    """What a parameter list declares, in order. A variable inside brackets (a closure's, a hook's) declares none."""
    found = []
    for part in arguments(text):
        part = ATTRIBUTE.sub("", part).strip()
        dollar, equals = outside(part, "$"), outside(part, "=")
        name = PARAMETER.match(part, dollar)
        if name is None or equals < dollar:
            continue
        default = part[equals + 1 : outside(part, "{", equals + 1)].strip()
        found.append(Parameter(name[1], MODIFIER.sub("", part[:dollar]).strip(" &.\n"), default))
    return tuple(found)


def returned(text: str) -> str:
    """The type after a parameter list, or nothing."""
    colon = re.match(r"\s*:\s*", text)
    if colon is None:
        return ""
    index = colon.end()
    while index < len(text):
        shape = text[index] == "{" and re.search(r"(?:array|object|list)$", text[:index])
        if text[index] in "(<" or shape:
            index = max(closing(text, index), index) if text[index] != "<" else text.find(">", index)
            if index < 0:
                return ""
        elif text[index] in " \t\n;,{`=":
            break
        index += 1
    return text[colon.end() : index]


def plain(declared: str) -> frozenset[str]:
    """A type as PHP knows it: `list<string>` is an `array`, `positive-int` an `int`, `?Foo` a `Foo` or null."""
    text = re.sub(r"\s+", "", declared.replace("\\|", "|"))
    text = re.sub(r"\b(callable|Closure)\([^()]*\)(?::\??[\w\\|]+)?", r"\1", text)
    while (flat := re.sub(r"<[^<>]*>|\{[^{}]*\}", "", text)) != text:
        text = flat
    text = ("null|" + text[1:] if text.startswith("?") else text).replace("(", "").replace(")", "")
    found = set()
    for part in re.split(r"[|&]", text):
        part = part.rsplit("\\", 1)[-1]
        part = "array" if re.fullmatch(r"(?:non-empty-)?(?:list|array)", part) else part
        part = re.sub(r"^[\w-]+-(string|int)$", r"\1", part)
        found |= {"int", "float", "string", "bool"} if part == "scalar" else {part}
    return frozenset(found - {""})


def parse(path: pathlib.Path) -> Type | None:
    code = path.read_text(encoding="utf-8")
    masked = COMMENT_OR_STRING.sub(blank, code)
    namespace, declaration = NAMESPACE.search(masked), DECLARATION.search(masked)
    if namespace is None or declaration is None:
        return None
    imports = {alias or name.rsplit("\\", 1)[-1]: name for name, alias in IMPORT.findall(masked)}
    body, kept = masked[declaration.end() :], uncommented(code)[declaration.end() :]

    def resolve(name: str) -> str:
        head, _, rest = name.partition("\\")
        if head == "":
            return rest
        return (imports[head] if head in imports else f"{namespace[1]}\\{head}") + (f"\\{rest}" if rest else "")

    inherited = re.findall(r"[\w\\]+", re.sub(r"\b(extends|implements)\b|:\s*\w+", " ", declaration[2]))
    traits = [name for group in TRAIT_USE.findall(body) for name in re.findall(r"[\w\\]+", group)]
    methods = {}
    promoted: set[str] = set()
    for method in METHOD.finditer(body):
        end = closing(body, method.end() - 1)
        methods[method[1]] = Method(parameters(kept[method.end() : end]), returned(kept[end + 1 :][:400]))
        promoted |= set(PROPERTY.findall(body[method.end() : end]))
    # The docblock of the type is the last comment before it, attributes and blank lines aside.
    before = re.sub(r"#\[(?:[^\[\]]|\[[^\[\]]*\])*\]", "", code[: declaration.start()]).rstrip()
    doc = before[before.rfind("/**") :] if before.endswith("*/") else ""
    return Type(
        name=f"{namespace[1]}\\{declaration[1]}",
        state="internal" if "@internal" in doc else "deprecated" if "@deprecated" in doc else "public",
        parents=tuple(resolve(name) for name in [*inherited, *traits]),
        members=frozenset(
            [*methods, *CONSTANT.findall(body), *CASE.findall(body)]
            + [f"${name}" for name in {*PROPERTY.findall(body), *promoted}]
        ),
        constants={one[1]: kept[one.end() : outside(kept, ";", one.end())] for one in CONSTANT.finditer(body)},
        methods=methods,
    )


class Code:
    """Every type of the framework, by full name and by short name."""

    def __init__(self, components: list[str]) -> None:
        self.of: dict[str, list[Type]] = {}
        self.types: dict[str, Type] = {}
        for component in components:
            found = [parse(path) for path in sorted((ROOT / component / "src").rglob("*.php"))]
            self.of[component] = [one for one in found if one is not None]
            self.types |= {one.name: one for one in self.of[component]}
        self.short: dict[str, list[Type]] = {}
        for one in self.types.values():
            self.short.setdefault(one.short, []).append(one)
        self.namespaces = {"\\".join(n.split("\\")[:i]) for n in self.types for i in range(1, n.count("\\") + 1)}
        self.methods: dict[str, list[tuple[Type, Method]]] = {}
        for one in self.types.values():
            for name, method in one.methods.items():
                self.methods.setdefault(name, []).append((one, method))

    def called(self, name: str) -> list[Type]:
        """The types a page can mean by a name, full, partly qualified or short; none for a type of someone else."""
        name = name.replace("\\\\", "\\").lstrip("\\")
        if name in self.types:
            return [self.types[name]]
        return [one for one in self.short.get(name.rsplit("\\", 1)[-1], []) if one.name.endswith(f"\\{name}")]

    def lineage(self, one: Type) -> tuple[list[Type], bool]:
        """A type and what it inherits, and whether all of it is known here (a PHP or vendor parent is not)."""
        seen, whole, queue = {one.name: one}, True, list(one.parents)
        while queue:
            name = queue.pop(0)
            if name in seen:
                continue
            parent = self.types.get(name)
            if parent is None:
                whole = False
                continue
            seen[name] = parent
            queue += parent.parents
        return list(seen.values()), whole

    def method(self, one: Type, name: str) -> tuple[Type, Method] | None:
        """A type's own or inherited method, with the type that declares it."""
        return next(((of, of.methods[name]) for of in self.lineage(one)[0] if name in of.methods), None)

    def value(self, default: str, owner: Type) -> str | None:
        """A default value in one spelling: `self::TTL` is what the constant holds, `1_000` is `1000`. None for a
        constant that is not the framework's, whose value is not known here."""
        for _ in range(3):
            constant = re.fullmatch(r"\\?((?:\w+\\)*\w+)::(\w+)", default.strip())
            if constant is None:
                break
            types = [owner] if constant[1] in {"self", "static"} else self.called(constant[1])
            held = [t.constants[constant[2]] for of in types for t in self.lineage(of)[0] if constant[2] in t.constants]
            if not held:
                # An enum's case is its own value.
                return None if not any(constant[2] in of.members for of in types) else default.rsplit("\\", 1)[-1]
            default = held[0]
        text = re.sub(r"\\?\b(?:\w+\\)+(\w+)", r"\1", default)
        return re.sub(r"(?<=\d)_(?=\d)", "", re.sub(r"\s+", "", text)).replace('"', "'").replace("\\", "")

    def has(self, one: Type, member: str) -> bool:
        if member in {"class", "from", "tryFrom", "cases"}:
            return True
        lineage, whole = self.lineage(one)
        return not whole or any(member in parent.members for parent in lineage)

    def constructor(self, one: Type) -> tuple[str, ...] | None:
        """The parameters of its constructor, or None when a parent outside the framework may declare it."""
        lineage, whole = self.lineage(one)
        for parent in lineage:
            if "__construct" in parent.methods:
                return parent.methods["__construct"].names
        return () if whole else None


@dataclasses.dataclass
class Page:
    path: str
    text: str
    ignored: set[str]
    used: set[str]

    def line(self, position: int) -> int:
        return self.text.count("\n", 0, position) + 1

    def code(self) -> list[tuple[int, str]]:
        """The fenced blocks and the code spans outside them, each with its position."""
        blocks = [(match.start(2), match[2]) for match in FENCE.finditer(self.text)]
        prose = FENCE.sub(blank, self.text)
        return blocks + [(match.start(2), match[2]) for match in SPAN.finditer(prose)]


def slug(heading: str) -> str:
    """GitHub's anchor of a heading."""
    text = re.sub(r"!?\[((?:[^\[\]]|\[[^\[\]]*\])*)\]\([^)]*\)", r"\1", heading)
    text = re.sub(r"<[^>`]+>", "", text) if "`" not in text else text
    return re.sub(r"[^\w\- ]", "", text.replace("`", "").replace("*", "").strip().lower()).replace(" ", "-")


def anchors(text: str) -> set[str]:
    seen: dict[str, int] = {}
    found = set(ANCHOR.findall(text))
    for heading in HEADING.findall(FENCE.sub(blank, text)):
        base = slug(heading)
        found.add(base if base not in seen else f"{base}-{seen[base]}")
        seen[base] = seen.get(base, 0) + 1
    return found


def check_links(docs: pathlib.Path, pages: list[Page]) -> list[str]:
    known = {page.path: anchors(page.text) for page in pages}
    findings = []
    for page in pages:
        for link in LINK.finditer(FENCE.sub(blank, page.text)):
            target, _, anchor = link[1].partition("#")
            if re.match(r"[a-z][a-z0-9+.-]*:", target):
                continue
            place = f"{page.path}:{page.line(link.start())}"
            path = os.path.normpath(os.path.join(os.path.dirname(page.path), target)) if target else page.path
            if path.startswith(".."):
                findings.append(f"{place} leaves the repository: {link[1]}")
            elif not (docs / path).exists():
                findings.append(f"{place} leads nowhere: {link[1]}")
            elif anchor and path in known and anchor not in known[path]:
                findings.append(f"{place} has no such heading: {link[1]}")
    return findings


def check_names(code: Code, pages: list[Page]) -> list[str]:
    findings = []

    def report(page: Page, position: int, name: str, why: str) -> None:
        if name in page.ignored:
            page.used.add(name)
        else:
            findings.append(f"{page.path}:{page.line(position)} {why}: {name}")

    for page in pages:
        for start, block in page.code():
            for match in QUALIFIED.finditer(block):
                name = match[1].replace("\\\\", "\\")
                if name not in code.types and name not in code.namespaces and not name.startswith(GENERATED):
                    report(page, start + match.start(), name, "names a type the code does not have")
            for match in MEMBER.finditer(block):
                candidates = code.called(match[1])
                if candidates and not any(code.has(one, match[2]) for one in candidates):
                    report(page, start + match.start(), f"{candidates[0].short}::{match[2]}", "names a missing member")
            for match in CONSTRUCTION.finditer(block):
                end = closing(block, match.end() - 1)
                known = [code.constructor(one) for one in code.called(match[1])]
                if end < 0 or not known or None in known:
                    continue
                for part in arguments(block[match.end() : end]):
                    named = NAMED.match(part)
                    if named and not any(named[1] in listed for listed in known if listed is not None):
                        name = f"{match[1].rsplit(chr(92), 1)[-1]}({named[1]}:)"
                        report(page, start + match.start(), name, "passes an argument that does not exist")
        for name in sorted(page.ignored - page.used):
            findings.append(f"{page.path}:1 ignores a name that needs no exception: {name}")
    return findings


def is_subsequence(part: tuple[str, ...], whole: tuple[str, ...]) -> bool:
    rest = iter(whole)
    return all(one in rest for one in part)


def documented(code: Code, page: Page, start: int, before: str, method: str) -> list[tuple[Type | None, Method]]:
    """The methods a signature may describe, each with its class when the page says which one it is; none when the
    signature is not the framework's."""
    declared = re.findall(r"\b(?:class|interface|enum|trait)\s+([A-Z]\w*)", before)
    if declared:
        owners = code.called(declared[-1])
        if not owners:
            return []
    else:
        paragraph = page.text[max(page.text.rfind(mark, 0, start) for mark in ("\n\n", "\n|", "\n- ", "\n#")) + 1 : start]
        headings = HEADING.findall(FENCE.sub(blank, page.text[: start - len(paragraph)]))
        places = [paragraph, *([headings[-1]] if headings else [])]
        named = [code.called(name) for place in places for name in reversed(re.findall(r"[\w\\]*[A-Z]\w*", place))]
        owners = next((types for types in named if any(code.method(one, method) for one in types)), [])
    found = [method_of for one in owners if (method_of := code.method(one, method)) is not None]
    return found or [(None, one) for _, one in code.methods.get(method, [])]


def differences(code: Code, owner: Type, method: Method, page: Method) -> list[str]:
    """What the page says of a method's types and defaults that the code does not."""
    found = []
    actual = {one.name: one for one in method.parameters}
    for one in page.parameters:
        real = actual[one.name]
        if one.type and real.type and plain(one.type) != plain(real.type):
            found.append(f"${one.name} is {real.type}, not {one.type}")
        if one.default and not real.default:
            found.append(f"${one.name} has no default")
        elif real.default and one.type and not one.default:
            found.append(f"${one.name} defaults to {real.default}")
        elif real.default and one.default and code.value(one.default, owner) != (
            code.value(real.default, owner) or code.value(one.default, owner)
        ):
            found.append(f"${one.name} defaults to {real.default}, not {one.default}")
    if page.returns and method.returns and plain(page.returns) != plain(method.returns):
        found.append(f"it returns {method.returns}, not {page.returns}")
    return found


def check_signatures(code: Code, pages: list[Page]) -> list[str]:
    findings = []
    for page in pages:
        for start, original in page.code():
            block = uncommented(original)
            for match in SIGNATURE.finditer(block):
                end = closing(block, match.end() - 1)
                inside = block[match.end() : end] if end > 0 else ""
                listed = parameters(inside.replace("\\|", "|"))
                # A list without one type is a call, which the names check reads; `set(int $value)` is a property's hook.
                if not any(one.type for one in listed) or (match[1] == "set" and [one.name for one in listed] == ["value"]):
                    continue
                known = documented(code, page, start, block[: match.start()], match[1])
                written = Method(listed, returned(block[end + 1 :].replace("\\|", "|")))
                partial = "…" in original[match.end() : end]
                same = [
                    (owner, method)
                    for owner, method in known
                    if written.names == method.names or (partial and is_subsequence(written.names, method.names))
                ]
                wrong = [differences(code, owner, method, written) if owner else [] for owner, method in same]
                if not known or [] in wrong:
                    continue
                name = f"{match[1]}({', '.join(f'${one}' for one in written.names)})"
                if name in page.ignored:
                    page.used.add(name)
                    continue
                if wrong:
                    why = "; ".join(min(wrong, key=len))
                else:
                    closest = max((method.names for _, method in known), key=lambda one: len(set(one) & set(written.names)))
                    why = f"it takes ({', '.join(f'${one}' for one in closest)})"
                findings.append(f"{page.path}:{page.line(start + match.start())} {name}: {why}")
    return findings


def check_types(code: Code, reference: list[Page]) -> list[str]:
    named = {word for page in reference for _, block in page.code() for word in re.findall(r"\w+", block)}
    return [
        f"{component}: no reference page names {one.name}"
        for component, types in code.of.items()
        for one in types
        if one.state == "public" and one.short not in named
    ]


def commands(names: list[str]) -> dict[str, set[str]]:
    """The commands of the two command lines, by what a page writes before their name."""
    wfl = ROOT / "bin/wfl"
    dispatcher = wfl.read_text(encoding="utf-8").partition('case "$sub" in')[2] if wfl.exists() else ""
    classes = [path for name in names for path in (ROOT / name / "src").rglob("*Command.php")]
    return {
        "wfl": set(DISPATCH.findall(dispatcher)),
        "bin/waffle": {name for path in classes for name in COMMAND.findall(path.read_text(encoding="utf-8"))},
    }


def check_commands(known: dict[str, set[str]], pages: list[Page]) -> list[str]:
    findings = []
    named: dict[str, set[str]] = {"wfl": set(), "bin/waffle": set()}
    for page in pages:
        for start, block in page.code():
            for match in CALLED.finditer(block):
                line, name = match[1] or match[3], match[2] or match[4]
                if known[line] and name not in known[line]:
                    findings.append(f"{page.path}:{page.line(start + match.start())} is no command: {line} {name}")
                elif page.path.startswith("reference/"):
                    named[line].add(name)
            if page.path.startswith("reference/"):
                # A table of console commands gives the name alone.
                named["bin/waffle"] |= known["bin/waffle"] & set(re.findall(r"[a-z][\w:-]*", block))
    return findings + [f"no reference page names {line} {one}" for line in known for one in sorted(known[line] - named[line])]


def in_reference(target: str) -> str:
    """The page a link of the reference index leads to, from the root of the documentation."""
    return os.path.normpath(os.path.join("reference", target.partition("#")[0]))


def rows(index: Page) -> dict[str, dict[str, list[str]]]:
    """The matrix of the reference index: component -> quadrant -> its pages. A row starts with the package."""
    found: dict[str, dict[str, list[str]]] = {}
    for line in index.text.splitlines():
        cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
        package = re.fullmatch(r"`waffle-commons/([\w-]+)`", cells[0]) if len(cells) == 5 else None
        if package is None:
            continue
        found[package[1]] = {
            quadrant: [in_reference(target) for target in LINK.findall(cell)]
            for quadrant, cell in zip(QUADRANTS, cells[1:])
        }
    return found


def check_matrix(components: list[str], pages: list[Page]) -> list[str]:
    index = next((page for page in pages if page.path == INDEX), None)
    matrix = rows(index) if index else {}
    findings = [f"no row for {component}" for component in components if component not in matrix]
    findings += [f"the row {name} names no component" for name in matrix if name not in components]
    findings += [f"{name} has no reference page" for name, row in matrix.items() if not row["reference"]]
    findings += [
        f"{name}: {page} is listed under {quadrant}"
        for name, row in matrix.items()
        for quadrant, listed in row.items()
        for page in listed
        if not page.startswith(f"{quadrant}/")
    ]
    linked = {in_reference(target) for target in LINK.findall(index.text)} if index else set()
    findings += [
        f"the index does not link {page.path}"
        for page in pages
        if page.path.startswith(QUADRANTS) and page is not index and page.path not in linked
    ]
    findings += [
        f"{ARCHITECTURE} does not name {component}"
        for page in pages
        if page.path == ARCHITECTURE
        for component in components
        if f"`{component}`" not in page.text
    ]
    return findings


def current_version() -> str | None:
    out = subprocess.run(["git", "-C", str(ROOT), "branch", "--show-current"], capture_output=True, text=True)
    return out.stdout.strip().removeprefix("pre-release/") if out.stdout.startswith("pre-release/") else None


def components() -> list[str]:
    out = subprocess.run(["bash", str(ROOT / "scripts/list-components.sh")], capture_output=True, text=True, check=True)
    return [name for name in out.stdout.split() if name not in NOT_DOCUMENTED]


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="wfl docs:coverage", description=(__doc__ or "").split("\n", 1)[0])
    parser.add_argument("checks", nargs="*", metavar="check", help=", ".join(CHECKS))
    parser.add_argument("--version")
    parser.add_argument("--all", action="store_true")
    options = parser.parse_args(argv)
    if unknown := set(options.checks) - set(CHECKS):
        parser.error(f"unknown check: {', '.join(sorted(unknown))} (one of {', '.join(CHECKS)})")
    wanted = options.checks or list(CHECKS)

    docs = ROOT / "documentation"
    pages = []
    for path in sorted(docs.rglob("*.md")):
        text = path.read_text(encoding="utf-8")
        ignored = {name.strip() for listed in IGNORE.findall(text) for name in listed.split(",")}
        pages.append(Page(path.relative_to(docs).as_posix(), text, ignored, set()))
    if not pages:
        print("✗ documentation/ holds no page: is the submodule checked out?")
        return 1
    current = [page for page in pages if page.path != "CHANGELOG.md"]
    reference = [page for page in current if page.path.startswith("reference/") and page.path != INDEX]
    names = components()
    code = Code(names)

    results: dict[str, list[str]] = {}
    # The signatures first: they use the same exceptions, which the names check then finds needed or not.
    if "signatures" in wanted or "names" in wanted:
        results["signatures"] = check_signatures(code, reference)
    if "names" in wanted:
        results["names"] = check_names(code, current)
    if "types" in wanted:
        results["types"] = check_types(code, reference)
    if "matrix" in wanted:
        results["matrix"] = check_matrix(names, current)
    if "commands" in wanted:
        results["commands"] = check_commands(commands(names), current)
    if "links" in wanted:
        results["links"] = check_links(docs, pages)

    failed = False
    for check in (one for one in CHECKS if one in wanted):
        findings = results[check]
        failed |= bool(findings)
        print(f"{'✗' if findings else '✓'} {check}: {len(findings) or 'nothing to report'}")
        for finding in findings if options.all else findings[:SHOWN]:
            print(f"    {finding}")
        if not options.all and len(findings) > SHOWN:
            print(f"    … and {len(findings) - SHOWN} more (--all)")

    version = options.version or current_version()
    stale = [(p.path, stamp) for p in current for stamp in STAMP.findall(p.text) if version and stamp != version]
    if stale:
        print(f"! {len(stale)} page(s) last verified for another version than {version}:")
        for path, stamp in stale:
            print(f"    {path} ({stamp})")
    # The index is a map: the matrix check holds it.
    guides = [page for page in current if page.path.startswith(QUADRANTS) and page.path != INDEX]
    if unstamped := [page.path for page in guides if not STAMP.search(page.text)]:
        print(f"! {len(unstamped)} page(s) without a stamp: nothing says when they were last verified")
        for path in unstamped:
            print(f"    {path}")
    public = sum(one.state == "public" for types in code.of.values() for one in types)
    print(f"  read: {len(current)} pages, {len(names)} components, {public} public types")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
