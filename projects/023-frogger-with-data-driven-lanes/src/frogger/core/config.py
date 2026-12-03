"""Rule tuning that is not part of a level: lives, scoring, hitboxes."""
from __future__ import annotations

from dataclasses import dataclass, fields


@dataclass(frozen=True, slots=True)
class GameConfig:
    lives: int = 3
    hop_cooldown: float = 0.12      # seconds between hops; stops key-repeat from teleporting
    respawn_delay: float = 1.0      # seconds the death splat stays on screen
    hitbox_inset: float = 0.15      # cells trimmed from each side of the frog for road hits
    home_tolerance: float = 0.5     # how far (cells) from a bay's column still counts as inside it
    score_forward: int = 10         # first time a life reaches a new row
    score_home: int = 50
    score_time_bonus: int = 10      # per whole second left when reaching home
    score_level_clear: int = 1000

    def __post_init__(self) -> None:
        if self.lives < 1:
            raise ValueError(f"lives must be >= 1, got {self.lives}")
        if not 0 <= self.hitbox_inset < 0.5:
            raise ValueError(f"hitbox_inset must be in [0, 0.5), got {self.hitbox_inset}")
        if not 0 < self.home_tolerance <= 1:
            raise ValueError(f"home_tolerance must be in (0, 1], got {self.home_tolerance}")
        for f in fields(self):
            if f.name in ("lives", "hitbox_inset", "home_tolerance"):
                continue
            if getattr(self, f.name) < 0:
                raise ValueError(f"{f.name} must be >= 0, got {getattr(self, f.name)}")
