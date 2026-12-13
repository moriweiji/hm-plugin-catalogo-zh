"""Catalogo ZH — backend API routes.

No routes exposed: the plugin is UI + client-side translation only
(Google Translate / MyMemory). No local credentials are read.
"""

from __future__ import annotations

from fastapi import APIRouter

router = APIRouter()
