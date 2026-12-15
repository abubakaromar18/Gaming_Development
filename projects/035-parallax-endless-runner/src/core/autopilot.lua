--- A bot that plays the game through the same controls as a person.
-- It runs the title-screen demo and, in the tests, plays many seeds for
-- minutes at a time: if it survives, the generated courses were beatable.

local Autopilot = {}

local DUCK_LEAD = 0.1 -- start ducking this long before a hanging obstacle

--- Controls for the game's next step.
function Autopilot.controls(game)
  local c = game.config
  local left, right = game.distance, game.distance + c.player_width
  for _, obstacle in ipairs(game.course.obstacles) do
    local kind = obstacle.kind
    if obstacle.x + kind.width > left then
      if kind.bottom > 0 then
        return { duck = (obstacle.x - right) / game.speed < DUCK_LEAD }
      end
      -- Put the top of the arc over the middle of the obstacle.
      local to_center = obstacle.x + kind.width / 2 - (left + right) / 2
      local jump = to_center / game.speed <= c.apex_time
      return { jump_pressed = jump and game.runner.grounded, jump = true }
    end
  end
  return {}
end

return Autopilot
