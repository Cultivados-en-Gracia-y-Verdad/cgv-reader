#!/usr/bin/env python3
"""Compatibility launcher. Manual completion is owned by the method's Manager."""
from pathlib import Path
import os
import runpy
import sys

reader = Path(__file__).resolve().parents[1]
method = Path(os.environ.get("CGV_METHOD_ROOT", reader.parent / "herramientas" / "CGV-curriculo"))
gate = method / "scripts" / "release-gate.py"
if not gate.is_file():
    sys.exit(f"Manual release checks belong to CGV-curriculo. Set CGV_METHOD_ROOT to that checkout. Missing: {gate}")
runpy.run_path(str(gate), run_name="__main__")
