use two_bone_ik::core::{Ground, Terrain, TerrainLayer};

#[test]
fn same_seed_same_world_different_seed_different_world() {
    let a = Terrain::hills(5);
    let b = Terrain::hills(5);
    let c = Terrain::hills(6);
    let xs: Vec<f32> = (-200..200).map(|i| i as f32 * 13.7).collect();
    assert!(xs.iter().all(|&x| a.height(x) == b.height(x)));
    assert!(xs.iter().any(|&x| a.height(x) != c.height(x)));
}

#[test]
fn hills_are_continuous_and_slope_matches_height() {
    let t = Terrain::hills(42);
    let h = 0.01;
    let mut x = -2000.0;
    while x < 2000.0 {
        let numeric = (t.height(x + h) - t.height(x - h)) / (2.0 * h);
        assert!((numeric - t.slope(x)).abs() < 0.02, "slope mismatch at {x}");
        assert!((t.height(x + 0.5) - t.height(x)).abs() < 1.0, "jump at {x}");
        x += 3.1;
    }
}

#[test]
fn heights_stay_within_the_layer_amplitudes() {
    let t = Terrain::stairs(3);
    for i in -5000..5000 {
        let y = t.height(i as f32 * 2.3);
        assert!(y.abs() <= 40.0 + 16.0 + 1e-3);
    }
}

#[test]
fn steps_are_flat_treads() {
    let t = Terrain::new(
        1,
        10.0,
        vec![TerrainLayer::Steps {
            width: 50.0,
            max_rise: 20.0,
        }],
    )
    .unwrap();
    assert_eq!(t.height(51.0), t.height(99.0));
    assert_eq!(t.slope(75.0), 0.0);
    assert_eq!(t.normal(75.0).y, 1.0);
}

#[test]
fn rejects_bad_layers() {
    assert!(Terrain::new(
        0,
        0.0,
        vec![TerrainLayer::Hills {
            spacing: 0.0,
            amplitude: 1.0
        }]
    )
    .is_err());
    assert!(Terrain::new(
        0,
        0.0,
        vec![TerrainLayer::Steps {
            width: 5.0,
            max_rise: f32::NAN
        }]
    )
    .is_err());
    assert!(Terrain::new(0, f32::INFINITY, vec![]).is_err());
}

#[test]
fn normals_point_up_and_are_unit_length() {
    let t = Terrain::hills(9);
    for i in -1000..1000 {
        let n = t.normal(i as f32 * 4.0);
        assert!(n.y > 0.0);
        assert!((n.length() - 1.0).abs() < 1e-4);
    }
}
