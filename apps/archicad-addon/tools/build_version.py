import argparse

LARGEST_PART_OF_A_WINDOWS_VERSION = 65534


def build_number(text: str) -> int:
    if not (text.isascii() and text.isdigit()) or int(text) > LARGEST_PART_OF_A_WINDOWS_VERSION:
        raise argparse.ArgumentTypeError(
            f"a build number is a whole number from 0 to {LARGEST_PART_OF_A_WINDOWS_VERSION}, not {text!r}"
        )
    return int(text)


def version_of_build(release: str, build: int) -> str:
    return f"{release}.{build}"


def add_build_argument(parser: argparse.ArgumentParser) -> None:
    parser.add_argument(
        "--build",
        type=build_number,
        default=0,
        help="the number of this build, larger for every later one; 0, the default, for a build of your own",
    )
