using CharacterAnimator.Core.Character;
using CharacterAnimator.Core.Clips;
using CharacterAnimator.Core.Poses;

namespace CharacterAnimator.Core.Tests;

public class ClipTests
{
    private static Keyframe Key(float time, float spine) => new(time, Pose.Of(spine: spine));

    private static float SpineAt(AnimationClip clip, double time) => clip.Sample(time).Get(Channel.Spine);

    [Fact]
    public void SamplingAtAKeyReturnsThatPose()
    {
        var clip = new AnimationClip("c", 1f, false, new[] { Key(0f, 10f), Key(0.4f, 30f), Key(1f, -5f) });
        Assert.Equal(10.0, SpineAt(clip, 0.0), 3);
        Assert.Equal(30.0, SpineAt(clip, 0.4f), 3);
        Assert.Equal(-5.0, SpineAt(clip, 1.0), 3);
    }

    [Fact]
    public void OneShotsHoldTheirLastPose()
    {
        var clip = new AnimationClip("c", 1f, false, new[] { Key(0f, 10f), Key(0.5f, 30f) });
        Assert.Equal(30.0, SpineAt(clip, 0.8), 3);
        Assert.Equal(30.0, SpineAt(clip, 50.0), 3);
    }

    [Fact]
    public void LoopsWrapSmoothlyThroughTheSeam()
    {
        var clip = new AnimationClip("c", 1f, true, new[] { Key(0f, 0f), Key(0.5f, 40f) });
        Assert.Equal(20.0, SpineAt(clip, 0.75), 3);
        Assert.Equal(SpineAt(clip, 0.3), SpineAt(clip, 7.3), 3);
        Assert.InRange(MathF.Abs(SpineAt(clip, 0.9999) - SpineAt(clip, 1.0)), 0f, 0.01f);
    }

    [Fact]
    public void InterpolationNeverOvershootsTheKeys()
    {
        // Catmull-Rom would dip below 0 before the steep rise and go above 100 after it.
        var clip = new AnimationClip("c", 1f, false, new[] { Key(0f, 0f), Key(0.4f, 1f), Key(0.5f, 99f), Key(1f, 100f) });
        for (var i = 0; i <= 1000; i++)
        {
            Assert.InRange(SpineAt(clip, i / 1000.0), 0f, 100f);
        }
    }

    [Fact]
    public void InvalidClipsAreRejected()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => new AnimationClip("c", 0f, true, new[] { Key(0f, 0f) }));
        Assert.Throws<ArgumentException>(() => new AnimationClip("c", 1f, true, Array.Empty<Keyframe>()));
        Assert.Throws<ArgumentException>(() => new AnimationClip("c", 1f, true, new[] { Key(0.2f, 0f) }));
        Assert.Throws<ArgumentException>(() => new AnimationClip("c", 1f, true, new[] { Key(0f, 0f), Key(0f, 1f) }));
        Assert.Throws<ArgumentException>(() => new AnimationClip("c", 1f, true, new[] { Key(0f, 0f), Key(1f, 1f) }));
        Assert.Throws<ArgumentException>(() => new AnimationClip("c", 1f, true, new[] { Key(0f, 0f) }, new ClipEvent("e", 1f)));
    }

    [Fact]
    public void BlendTreeMixesPosesAndDurations()
    {
        var tree = new BlendTree1D("Speed",
            (0f, TestClips.Constant("a", 0f, duration: 2f)),
            (100f, TestClips.Constant("b", 10f, duration: 1f)),
            (300f, TestClips.Constant("c", 50f, duration: 0.5f)));

        Assert.Equal(5.0, tree.Sample(0.0, 50f).Get(Channel.Spine), 3);
        Assert.Equal(1.5, tree.DurationAt(50f), 3);
        Assert.Equal(30.0, tree.Sample(0.0, 200f).Get(Channel.Spine), 3);
        Assert.Equal(0.75, tree.DurationAt(200f), 3);
    }

    [Fact]
    public void BlendTreeClampsOutsideItsRangeAndPicksTheHeavierClip()
    {
        var tree = new BlendTree1D("Speed", (0f, TestClips.Constant("a", 0f)), (100f, TestClips.Constant("b", 10f)));
        Assert.Equal(0.0, tree.Sample(0.0, -50f).Get(Channel.Spine), 3);
        Assert.Equal(10.0, tree.Sample(0.0, 900f).Get(Channel.Spine), 3);
        Assert.Equal("a", tree.DominantClip(49f).Name);
        Assert.Equal("b", tree.DominantClip(51f).Name);
    }

    [Fact]
    public void InvalidBlendTreesAreRejected()
    {
        var loop = TestClips.Constant("a", 0f);
        var oneShot = TestClips.Constant("b", 0f, loops: false);
        Assert.Throws<ArgumentException>(() => new BlendTree1D("Speed", (0f, loop)));
        Assert.Throws<ArgumentException>(() => new BlendTree1D("Speed", (5f, loop), (5f, loop)));
        Assert.Throws<ArgumentException>(() => new BlendTree1D("Speed", (0f, loop), (5f, oneShot)));
    }

    [Fact]
    public void FighterJointsNeverBendBackwards()
    {
        var joints = new[] { Channel.FrontElbow, Channel.BackElbow, Channel.FrontKnee, Channel.BackKnee };
        foreach (var state in FighterGraph.Build().States)
        {
            for (var i = 0; i <= 200; i++)
            {
                var pose = state.Motion.Sample(i / 200.0, i * 2f);
                Assert.All(joints, joint => Assert.True(pose.Get(joint) >= 0f, $"{state.Name}: {joint} at {i / 200.0}"));
            }
        }
    }

    [Fact]
    public void LowestBodyPointRestsOnTheGroundAndFacingMirrors()
    {
        var pose = FighterClips.Run.Sample(0.3);
        var right = Figure.Solve(pose, new Vec2(100f, 200f), 1);
        var left = Figure.Solve(pose, new Vec2(100f, 200f), -1);

        Assert.Equal(200.0, Math.Max(right.FrontFoot.Y, right.BackFoot.Y), 3);
        Assert.Equal(right.FrontFoot.X - 100f, 100f - left.FrontFoot.X, 3);
        Assert.Equal(right.HeadTop.Y, left.HeadTop.Y);
        Assert.Throws<ArgumentOutOfRangeException>(() => Figure.Solve(pose, default, 0));
    }
}
