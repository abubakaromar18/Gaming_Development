function love.conf(t)
  t.identity = "parallax-endless-runner"
  t.version = "11.5"
  t.window.title = "Dusk Runner: parallax layers and a closed-form speed ramp"
  t.window.width = 1200
  t.window.height = 600
  t.window.resizable = true
  t.window.minwidth = 400
  t.window.minheight = 200
  t.window.msaa = 4
  t.modules.audio = false
  t.modules.sound = false
  t.modules.physics = false
  t.modules.joystick = false
end
