"""Tests of scripts/docs-coverage.py (`wfl docs:coverage`): python3 -m unittest discover -s scripts/tests

Each test writes a small framework (two components) and a page or two, and reads what the tool reports.
"""
from __future__ import annotations

import contextlib
import importlib.util
import io
import pathlib
import sys
import tempfile
import textwrap
import unittest
from unittest import mock

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / "docs-coverage.py"
SPEC = importlib.util.spec_from_file_location("docs_coverage", SCRIPT)
assert SPEC is not None and SPEC.loader is not None
docs_coverage = importlib.util.module_from_spec(SPEC)
sys.modules["docs_coverage"] = docs_coverage
SPEC.loader.exec_module(docs_coverage)

CODE = {
    "contracts/src/Box/BoxInterface.php": r"""
        <?php
        namespace Waffle\Commons\Contracts\Box;

        interface BoxInterface
        {
            public const string MARK = 'box';

            /** @param list<string> $labels */
            public function open(string $key, array $labels = [], int $ttl = 60): ?string;
        }
        """,
    "store/src/Box.php": r"""
        <?php
        namespace Waffle\Commons\Store;

        use Psr\Log\LoggerInterface;
        use Waffle\Commons\Contracts\Box\BoxInterface;

        /** A box. A comment with 'quotes, and { a brace. */
        #[Marker('a [bracket]')]
        final class Box implements BoxInterface
        {
            public const int SIZE = 1_000;

            public function __construct(
                private readonly LoggerInterface $logger,
                public private(set) int $size = self::SIZE {
                    set(int $value) {
                        if ($value < 1 || $value > 10) {
                            throw new \ValueError("no $value, 'no'");
                        }
                        $this->size = $value;
                    }
                },
                private string $path = 'php://stderr',
            ) {}

            #[\Override]
            public function open(string $key, array $labels = [], int $ttl = 60): ?string
            {
                return null;
            }
        }
        """,
    "store/src/Kind.php": r"""
        <?php
        namespace Waffle\Commons\Store;

        enum Kind: string
        {
            case Small = 's';
        }
        """,
    "store/src/Helper.php": r"""
        <?php
        namespace Waffle\Commons\Store;

        /** @internal The store's own. */
        final class Helper {}
        """,
    "store/src/Old.php": r"""
        <?php
        namespace Waffle\Commons\Store;

        /** @deprecated since 0.1.0-beta8: use Box; removed in 1.0.0-RC1. */
        final class Old {}
        """,
    "store/src/StoreException.php": r"""
        <?php
        namespace Waffle\Commons\Store;

        final class StoreException extends \RuntimeException {}
        """,
    "store/src/Command/FillCommand.php": r"""
        <?php
        namespace Waffle\Commons\Store\Command;

        /** @internal */
        final class FillCommand
        {
            public function getName(): string
            {
                return 'store:fill';
            }
        }
        """,
    "bin/wfl": """
        main() {
          case "$sub" in
            up)          cmd_up "$@" ;;
            store:check) cmd_script store.py "$@" ;;
            help|-h|--help) cmd_help ;;
            *) die "unknown command" ;;
          esac
        }
        """,
}

INDEX = """
    # Reference

    | Component | Learn | Do | Look up | Understand |
    |---|---|---|---|---|
    | `waffle-commons/contracts` | — | — | [contracts](contracts.md) | — |
    | `waffle-commons/store` | — | [store a thing](../how-to/store.md) | [store](store.md) | — |
    """

STORE = r"""
    # Store

    `BoxInterface`, `Kind`, `StoreException`, `store:fill`, `wfl up`, `wfl store:check`, `wfl help`.

    ## `Waffle\Commons\Store\Box`
    """


class DocsCoverageTest(unittest.TestCase):
    def report(self, checks: str, pages: dict[str, str] | None = None, **options: str) -> tuple[int, str]:
        """The exit code and the output of the tool over the pages given, laid over a set that has nothing to report."""
        files = {
            "documentation/reference/index.md": INDEX,
            "documentation/reference/contracts.md": "# Contracts\n",
            "documentation/reference/store.md": STORE,
            "documentation/how-to/store.md": "# Store a thing\n",
            **CODE,
        }
        files |= {f"documentation/{path}": text for path, text in (pages or {}).items()}
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            for path, text in files.items():
                (root / path).parent.mkdir(parents=True, exist_ok=True)
                (root / path).write_text(textwrap.dedent(text).lstrip("\n"), encoding="utf-8")
            out = io.StringIO()
            with (
                mock.patch.object(docs_coverage, "ROOT", root),
                mock.patch.object(docs_coverage, "components", lambda: ["contracts", "store"]),
                contextlib.redirect_stdout(out),
            ):
                code = docs_coverage.main([*checks.split(), "--version", options.get("version", "1.2.0"), "--all"])
        return code, out.getvalue()

    def assertClean(self, checks: str, pages: dict[str, str] | None = None) -> None:
        code, out = self.report(checks, pages)
        self.assertEqual(0, code, out)

    def assertReports(self, expected: str, checks: str, pages: dict[str, str]) -> None:
        code, out = self.report(checks, pages)
        self.assertEqual(1, code, out)
        self.assertIn(expected, out)

    def store(self, text: str) -> dict[str, str]:
        return {"reference/store.md": textwrap.dedent(STORE) + "\n" + textwrap.dedent(text)}

    def test_a_complete_set_has_nothing_to_report(self) -> None:
        code, out = self.report("")
        self.assertEqual(0, code, out)
        self.assertIn("read: 4 pages, 2 components, 4 public types", out)

    # types

    def test_a_public_type_no_reference_page_names_is_reported(self) -> None:
        self.assertReports(
            r"store: no reference page names Waffle\Commons\Store\Kind", "types", {"reference/store.md": "`Box` and a Kind."}
        )

    def test_an_internal_and_a_deprecated_type_need_no_page(self) -> None:
        _, out = self.report("types", {"reference/store.md": "Nothing."})
        self.assertNotIn("Helper", out)
        self.assertNotIn("Old", out)

    # names

    def test_a_name_the_code_does_not_have_is_reported(self) -> None:
        for name in (r"Waffle\Commons\Store\Gone", r"\Waffle\Commons\Store\Gone", r"Waffle\\Commons\\Store\\Gone"):
            self.assertReports(r"store.md:7 names a type the code does not have", "names", self.store(f"`{name}`"))

    def test_a_namespace_a_type_and_a_generated_class_are_names(self) -> None:
        self.assertClean("names", self.store(r"`Waffle\Commons\Store\{Box, Kind}` `Waffle\Generated\Anything`"))

    def test_a_missing_member_is_reported(self) -> None:
        for member in ("Box::gone", "Box::GONE", "Kind::Large", "Box::$gone"):
            self.assertReports(f"names a missing member: {member}", "names", self.store(f"`{member}`"))

    def test_an_own_and_an_inherited_member_exist(self) -> None:
        self.assertClean("names", self.store("`Box::open()` `Box::MARK` `Box::SIZE` `Kind::Small` `Kind::from()` `Box::$size`"))

    def test_nothing_is_said_of_a_type_with_a_parent_outside_the_framework(self) -> None:
        self.assertClean("names", self.store("`StoreException::getMessage()` `App\\Thing::anything()`"))

    def test_a_named_argument_must_exist(self) -> None:
        self.assertClean("names", self.store("`new Box(logger: $l, size: 3)`"))
        self.assertReports("passes an argument that does not exist: Box(limit:)", "names", self.store("`new Box(limit: 3)`"))
        self.assertReports("Box(limit:)", "names", self.store("```php\n#[Box(limit: 3)]\n```"))

    def test_a_page_may_name_what_is_gone_when_it_says_so(self) -> None:
        said = "<!-- docs-coverage: ignore Box::gone -->\n"
        self.assertClean("names", self.store(said + "`Box::gone()` was removed."))
        self.assertReports("ignores a name that needs no exception: Box::gone", "names", self.store(said))

    # signatures

    def test_an_exact_signature_is_accepted(self) -> None:
        self.assertClean(
            "signatures",
            self.store(
                """
                ```php
                public function __construct(
                    LoggerInterface $logger,
                    int $size = self::SIZE, // not $limit
                    string $path = 'php://stderr',
                );
                public function open(string $key, array $labels = [], int $ttl = 60): ?string;
                ```
                """
            ),
        )

    def test_a_page_may_be_more_precise_and_give_a_constants_value(self) -> None:
        self.assertClean(
            "signatures",
            self.store(
                "`open(non-empty-string $key, list<string> $labels = [], positive-int $ttl = 60): string|null` "
                "`__construct(LoggerInterface $logger, int $size = 1000, string $path = 'php://stderr')`"
            ),
        )

    def test_a_wrong_signature_is_reported(self) -> None:
        for signature, why in {
            "open(array $labels, string $key, int $ttl)": "it takes ($key, $labels, $ttl)",
            "open(string $key, array $labels = [])": "it takes ($key, $labels, $ttl)",
            "open(int $key, array $labels = [], int $ttl = 60)": "$key is string, not int",
            "open(string $key, array $labels = [], int $ttl = 30)": "$ttl defaults to 60, not 30",
            "open(string $key, array $labels, int $ttl = 60)": "$labels defaults to []",
            "open(string $key = '', array $labels = [], int $ttl = 60)": "$key has no default",
            "open(string $key, array $labels = [], int $ttl = 60): string": "it returns ?string, not string",
            "__construct(LoggerInterface $logger, int $size = 5, string $path = 'php://stderr')": "$size defaults to self::SIZE",
        }.items():
            with self.subTest(signature):
                self.assertReports(why, "signatures", self.store(f"`{signature}`"))

    def test_an_ellipsis_leaves_parameters_out(self) -> None:
        self.assertClean("signatures", self.store("`open(string $key, …): ?string`"))
        self.assertReports("it takes", "signatures", self.store("`open(string $name, …): ?string`"))

    def test_the_row_names_the_class_before_the_heading_does(self) -> None:
        page = "# Classes\n\n| Class | Constructor |\n|---|---|\n| `Box` | `__construct(LoggerInterface $logger)` |\n"
        self.assertReports("store.md:5 __construct($logger): it takes ($logger, $size, $path)", "signatures", {"reference/store.md": page})

    def test_a_call_a_hook_and_the_readers_own_class_are_not_signatures(self) -> None:
        self.assertClean(
            "signatures",
            self.store(
                """
                `open($key)`

                ```php
                public int $size { set(int $value) { $this->size = $value; } }

                final class Mine
                {
                    public function __construct(private int $other) {}
                }
                ```
                """
            ),
        )

    # commands

    def test_a_command_a_page_writes_must_exist(self) -> None:
        self.assertReports("store.md:7 is no command: wfl down", "commands", self.store("`wfl down`"))
        self.assertReports("is no command: bin/waffle store:empty", "commands", self.store("`php bin/waffle store:empty`"))
        self.assertReports("is no command: wfl down", "commands", {"how-to/store.md": "```bash\n./bin/wfl down\n```\n"})

    def test_a_sentence_about_a_command_line_is_not_a_command(self) -> None:
        self.assertClean("commands", self.store("`// set by bin/waffle when it runs` and the wfl tool, `wfl <command>`"))

    def test_every_command_must_be_on_a_reference_page(self) -> None:
        page = {"reference/store.md": "`wfl up` `wfl help`", "how-to/store.md": "`wfl store:check`"}
        self.assertReports("no reference page names wfl store:check", "commands", page)
        self.assertReports("no reference page names bin/waffle store:fill", "commands", page)

    # links

    def test_a_link_must_lead_somewhere(self) -> None:
        self.assertReports("leads nowhere: gone.md", "links", self.store("[a](gone.md)"))
        self.assertReports("has no such heading: #gone", "links", self.store("[a](#gone)"))
        self.assertReports("has no such heading: ../how-to/store.md#gone", "links", self.store("[a](../how-to/store.md#gone)"))
        self.assertReports("leaves the repository: ../../store/CHANGELOG.md", "links", self.store("[a](../../store/CHANGELOG.md)"))

    def test_a_good_link_is_accepted(self) -> None:
        self.assertClean(
            "links",
            self.store(
                """
                ## `Box` — the [class](store.md), twice

                ## Same

                ## Same

                [a](#box--the-class-twice) [b](#same) [c](#same-1) [d](https://example.com/#x) [e](../how-to/store.md#store-a-thing)

                ```md
                [f](gone.md)
                ```
                """
            ),
        )

    def test_a_changelog_keeps_the_names_of_its_time_but_not_a_dead_link(self) -> None:
        self.assertClean("names", {"CHANGELOG.md": r"`Waffle\Commons\Store\Gone`"})
        self.assertReports("CHANGELOG.md:1 leads nowhere", "links", {"CHANGELOG.md": "[a](gone.md)"})

    # matrix

    def test_the_matrix_must_be_complete(self) -> None:
        rows = textwrap.dedent(INDEX)
        without = "\n".join(line for line in rows.splitlines() if "/store`" not in line)
        self.assertReports("no row for store", "matrix", {"reference/index.md": without})
        self.assertReports("the index does not link how-to/store.md", "matrix", {"reference/index.md": without})
        self.assertReports("store has no reference page", "matrix", {"reference/index.md": rows.replace("[store](store.md)", "—")})
        self.assertReports("the row stone names no component", "matrix", {"reference/index.md": rows.replace("/store`", "/stone`")})
        moved = rows.replace("[store a thing](../how-to/store.md) | [store](store.md)", "— | [a](../how-to/store.md) [b](store.md)")
        self.assertReports("store: how-to/store.md is listed under reference", "matrix", {"reference/index.md": moved})

    def test_the_architecture_page_names_every_component(self) -> None:
        index = textwrap.dedent(INDEX) + "\n[a](../explanation/architecture.md)\n"
        pages = {"reference/index.md": index, "explanation/architecture.md": "`contracts` and the store."}
        self.assertReports("explanation/architecture.md does not name store", "matrix", pages)
        self.assertClean("matrix", {**pages, "explanation/architecture.md": "`contracts` and `store`."})

    # stamps and usage

    def test_an_older_stamp_is_a_reminder_not_a_failure(self) -> None:
        for stamp in (
            "> *Verified for Waffle Framework 1.1.0 running on PHP 8.5.14+.*",
            "> **Release:** `1.1.0` &nbsp;|&nbsp; *Boxes with a label*",
        ):
            page = self.store(stamp)
            code, out = self.report("links", page)
            self.assertEqual(0, code, out)
            self.assertIn("reference/store.md (1.1.0)", out)
            self.assertNotIn("last verified for", self.report("links", page, version="1.1.0")[1])

    def test_a_page_without_a_stamp_is_named_and_the_index_needs_none(self) -> None:
        code, out = self.report("links", self.store("In `1.1.0`, a **Release:** of boxes."))
        self.assertEqual(0, code, out)
        self.assertIn("without a stamp", out)
        self.assertIn("    reference/store.md\n", out)
        self.assertNotIn("    reference/index.md\n", out)
        self.assertNotIn("    reference/store.md\n", self.report("links", self.store("> **Release:** `1.2.0`"))[1])

    def test_an_unknown_check_is_a_usage_error(self) -> None:
        with self.assertRaises(SystemExit) as stop, contextlib.redirect_stderr(io.StringIO()) as error:
            docs_coverage.main(["spelling"])
        self.assertEqual(2, stop.exception.code)
        self.assertIn("unknown check: spelling", error.getvalue())


if __name__ == "__main__":
    unittest.main()
