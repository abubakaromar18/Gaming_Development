"""Game-agnostic headless simulation: run, check, aggregate, analyze, replay."""

from .agents import RandomAgent
from .balance import BalanceThresholds, Finding, Severity, analyze
from .corpus import CorpusError, FailureCase, corpus_from_dict, corpus_to_dict, merge
from .game import Agent, Game
from .match import MatchJob, MatchResult, Outcome, run_match
from .report import format_report, report_to_dict
from .runner import Executor, SimConfig, SimulationRun, plan_matches, run_simulation
from .stats import MatchupStats, Proportion, Summary, summarize, wilson_interval

__all__ = [
    "Agent",
    "BalanceThresholds",
    "CorpusError",
    "Executor",
    "FailureCase",
    "Finding",
    "Game",
    "MatchJob",
    "MatchResult",
    "MatchupStats",
    "Outcome",
    "Proportion",
    "RandomAgent",
    "Severity",
    "SimConfig",
    "SimulationRun",
    "Summary",
    "analyze",
    "corpus_from_dict",
    "corpus_to_dict",
    "format_report",
    "merge",
    "plan_matches",
    "report_to_dict",
    "run_match",
    "run_simulation",
    "summarize",
    "wilson_interval",
]
