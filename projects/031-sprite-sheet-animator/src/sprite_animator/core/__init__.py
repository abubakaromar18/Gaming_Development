"""Pure animation core: sheet geometry, clips, the animator, and the JSON loader.

Nothing in this package imports pygame, reads the clock, or touches files
other than through ``load_library``.
"""
from .animator import Animator
from .clip import Clip, PlayMode, validate_transitions
from .events import AnimationEvent, ClipFinished, ClipLooped, FrameEvent
from .library import AnimationDataError, AnimationLibrary, load_library, parse_library
from .sheet import Rect, SheetLayout

__all__ = [
    "AnimationDataError",
    "AnimationEvent",
    "AnimationLibrary",
    "Animator",
    "Clip",
    "ClipFinished",
    "ClipLooped",
    "FrameEvent",
    "PlayMode",
    "Rect",
    "SheetLayout",
    "load_library",
    "parse_library",
    "validate_transitions",
]
