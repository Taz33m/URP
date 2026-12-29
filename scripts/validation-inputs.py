#!/usr/bin/env python3
"""Fetch pinned Turbulence Modeling Resource grids into a local test directory."""

import argparse
from hashlib import sha256
from pathlib import Path
from urllib.request import urlopen

REVISION = "20a39f549dbff988a6accc421ac84dafc4487695"
BASE = f"https://raw.githubusercontent.com/TMBWG/turbmodels/{REVISION}"
GRIDS = {
    "NACA0012_grids/n0012_113-33.p2dfmt": "669fff259b59ac4df557ad3bfef6be0794ac5eacc0f45ec1ce9715f75dfd1654",
    "NACA0012_grids/n0012_225-65.p2dfmt": "66817d6bbc9353cb0ca9867f958da1bcce6485f7d68ec7038362a341bdb0fa8c",
    "NACA4412sep_grids/n4412_225-65.p2dfmt": "44ae64aa1918b6d45ffcbcfc4293821c5c19c260e7b867a79103c2439871d052",
    "Bump/Grids/bump_3levelsdown_177x81.p2dfmt": "0f11cf2818516326be73b4523d84b7132f395df354b300aa1caf3971bff16902",
    "Smitscurve_grids/smits_3levdn_129x49.p2dfmt": "4ff3d8d1672ee861fe438ed153e8d933c3497316700482aa8eb13d114f81b78a",
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    directory = parser.parse_args().directory
    directory.mkdir(parents=True, exist_ok=True)
    for remote, digest in GRIDS.items():
        target = directory / Path(remote).name
        exists = target.exists()
        if exists:
            data = target.read_bytes()
        else:
            with urlopen(f"{BASE}/{remote}", timeout=30) as response:
                data = response.read()
        if sha256(data).hexdigest() != digest:
            raise SystemExit(f"SHA-256 mismatch for {target}. No file written.")
        if not exists:
            with target.open("xb") as output:
                output.write(data)
        print(f"Verified {target}")


if __name__ == "__main__":
    main()
