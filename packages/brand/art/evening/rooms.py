from __future__ import annotations

from company import caller
from company import dancing
from company import dog
from company import film
from company import ladder
from company import moving
from company import party
from company import toast
from families import baby
from families import chasing
from families import chess
from families import cook
from families import dinner
from families import jumping
from families import lifting
from families import stars
from families import story
from families import waving
from pastimes import architect
from pastimes import cello
from pastimes import gardener
from pastimes import library
from pastimes import painter
from pastimes import piano
from pastimes import reader
from pastimes import rocking
from pastimes import workshop
from pastimes import yoga

ROOMS = {
    (0, 6): stars,
    (1, 6): painter,
    (2, 6): toast,
    (3, 6): yoga,
    (0, 5): reader,
    (1, 5): piano,
    (2, 5): gardener,
    (3, 5): ladder,
    (0, 4): baby,
    (1, 4): party,
    (2, 4): architect,
    (3, 4): caller,
    (0, 3): dancing,
    (1, 3): dinner,
    (2, 3): jumping,
    (3, 3): cello,
    (0, 2): cook,
    (1, 2): waving,
    (2, 2): film,
    (3, 2): lifting,
    (0, 1): rocking,
    (1, 1): library,
    (2, 1): chasing,
    (3, 1): story,
    (0, 0): workshop,
    (1, 0): moving,
    (2, 0): dog,
    (3, 0): chess,
}
