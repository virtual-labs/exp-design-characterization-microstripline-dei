## Procedure

1. Click the **Concept** tab to review the structure, key concepts, and model limitations. Read the explanation of impedance matching in **Why 50 Ω?**, then select **Design & Simulation**.

2. By default, **Design** mode is selected. Keep **Nominal FR-4** as the material preset. Set target impedance to 50 Ω, operating frequency to 3 GHz, electrical length to 90°, and port impedance to 50 Ω. Keep the default material parameters.

3. Select **Practical low-loss · smooth copper**. Keep the sweep at 0.1–10 GHz (201 points) and click **Run Simulation**.

4. Record strip width (W), physical length (L), characteristic impedance (Z₀), and guided wavelength (λg). In **Secondary results**, note effective permittivity, electrical length, phase velocity, propagation delay, and total attenuation per unit length. Examine **3D View**, **Top View**, and **Cross-section**; drag to rotate and use +/− to zoom.

5. Open **S-parameters** under **Results & analysis**. Explore the plots using the **Frequency marker**, then click **Operating frequency (3 GHz)** to record S₁₁ and S₂₁ magnitudes (dB) and phases (degrees), where defined.

6. Open **Impedance & loss**. Observe the variation of characteristic impedance, effective permittivity, and conductor, dielectric, and total attenuation with frequency.

7. Open **Field distribution** and examine **Electric field** and **Magnetic field**. Identify their directions relative to the strip and ground plane.

8. Open **Equivalent circuit**. Record the per-unit-length R′, L′, G′, and C′ values at 3 GHz.

9. Switch to **Analysis** and enter W and L from Step 4. Keep the remaining inputs unchanged, run the simulation, and compare impedance and electrical length with the design targets.

10. Change only W to 4 mm and run the simulation. Record the new impedance and total attenuation per unit length. In **S-parameters**, record S₁₁ and S₂₁ magnitudes at **Operating frequency (3 GHz)** and compare with the original design.

11. Keep the geometry from Step 10 and select **Ideal lossless**. Run the simulation and compare attenuation and S₂₁ magnitude at 3 GHz with the practical case.

12. Return to **Design**, select **Low-loss PTFE-class**, and restore the practical loss model. Keep the operating conditions and frequency sweep from Steps 2–3 and run the simulation. Compare W, L, λg, effective permittivity, and total attenuation per unit length with the FR-4 results. Summarize the effects of strip width, substrate material, and loss.

**Notes:**

- Run the simulation after changing inputs. Correct highlighted errors and record any warnings or unavailable results; missing values are not zero.
- Field patterns are qualitative illustrations. The RLGC circuit is an approximate low-loss equivalent at the operating frequency only.
- The −200 dB plotting floor is not an exact magnitude; undefined phases should be recorded as undefined.
- Rounded W and L may cause small differences in Analysis mode. Ideal lossless attenuation is zero, but impedance mismatch may still reduce transmission.
