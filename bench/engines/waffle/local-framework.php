<?php

declare(strict_types=1);

/**
 * Makes the skeleton's composer.json take waffle-commons/* from a folder of checkouts. Packagist only has the
 * released packages: an image that took them from there would measure the previous release.
 *
 *   php local-framework.php <folder of checkouts> <version>      in the folder of the skeleton's composer.json
 *
 * Copies the composer.json and src/ of each package the skeleton needs, and of each one those need, to
 * /framework/<name>, names them as path repositories at <version>, and closes Packagist to waffle-commons/*: a
 * missing package stops the build instead of coming from a release. The development requirements go: Composer resolves
 * them even with --no-dev, and one of them is a waffle-commons package this image has no use for.
 */

/** @return list<string> the waffle-commons packages this composer.json requires, by their folder's name */
$needs = static function (string $file): array {
    $composer = json_decode((string) file_get_contents($file), true, 512, JSON_THROW_ON_ERROR);
    $names = array_filter(
        array_keys($composer['require'] ?? []),
        static fn(string $name): bool => str_starts_with($name, 'waffle-commons/'),
    );

    return array_values(array_map(static fn(string $name): string => substr($name, strlen('waffle-commons/')), $names));
};

[, $source, $version] = $argv;
$queue = $needs('composer.json');
$copied = [];
while ($queue !== []) {
    $name = array_shift($queue);
    if (isset($copied[$name])) {
        continue;
    }

    $checkout = "{$source}/{$name}";
    if (!is_file("{$checkout}/composer.json") || !is_dir("{$checkout}/src")) {
        fwrite(STDERR, "waffle-commons/{$name} is not in the build context: export it too.\n");
        exit(1);
    }

    mkdir("/framework/{$name}", recursive: true);
    copy("{$checkout}/composer.json", "/framework/{$name}/composer.json");
    passthru('cp -R ' . escapeshellarg("{$checkout}/src") . ' ' . escapeshellarg("/framework/{$name}/src"), $status);
    if ($status !== 0) {
        exit(1);
    }

    $copied[$name] = "waffle-commons/{$name}";
    array_push($queue, ...$needs("{$checkout}/composer.json"));
}

$composer = json_decode((string) file_get_contents('composer.json'), true, 512, JSON_THROW_ON_ERROR);
unset($composer['require-dev']);
$composer['repositories'] = [
    [
        'type' => 'path',
        'url' => '/framework/*',
        'options' => ['symlink' => false, 'versions' => array_fill_keys(array_values($copied), $version)],
    ],
    ['type' => 'composer', 'url' => 'https://repo.packagist.org', 'exclude' => ['waffle-commons/*']],
    ['packagist.org' => false],
];
file_put_contents(
    'composer.json',
    json_encode($composer, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . "\n",
);
sort($copied);
echo 'From the build context at ', $version, ': ', implode(', ', $copied), "\n";
