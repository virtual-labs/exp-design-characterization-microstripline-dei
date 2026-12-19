## Procedure

1. Click the **Concept** tab to review the structure, key concepts, and model limitations. Read the explanation of impedance matching in **Why 50 Ω?**, then select **Design & Simulation**.

2. Now select **Design** mode. Choose **Nominal FR-4** as the material preset. Set the target impedance to 50 Ω, operating frequency to 3 GHz, electrical length to 90°, and port impedance to 50 Ω. Keep the default substrate and conductor parameters. Type the required values within the allowed limits.

3. Select **Practical low-loss · smooth copper** as the loss model. Keep the frequency sweep from 0.1 GHz to 10 GHz (201 points) and click **Run Simulation**. Check the status below the button to confirm completion and note any warnings.

4. Record the calculated strip width (W), physical length (L), characteristic impedance (Z₀), and guided wavelength (λg). Open **Secondary results** and note the effective permittivity, electrical length, phase velocity, propagation delay, and total attenuation per unit length. Observe the calculated dimensions in the **3D View**, **Cross-section**, and **Top View**.

5. Under **Results & analysis**, select **S-parameters**. Observe the magnitude and phase plots of S₁₁ and S₂₁. Use the **Frequency marker** to examine different sweep frequencies, and the **Operating frequency (3 GHz)** button to record the values at 3 GHz.

6. Select **Impedance & loss**. Observe how the characteristic impedance, effective permittivity, conductor attenuation, dielectric attenuation, and total attenuation vary with frequency.

7. Select **Field distribution** and examine the **Electric field** and **Magnetic field** views. Identify the directions of the fields relative to the strip and ground plane. Treat the field patterns as qualitative illustrations, not measurements of field strength.

8. Select **Equivalent circuit** and record the per-unit-length values of R′, L′, G′, and C′ at the operating frequency.

9. Switch to **Analysis** mode and enter the strip width and physical length recorded in Step 4. Keep all other parameters unchanged and click **Run Simulation**. Compare the calculated characteristic impedance and electrical length with the design targets.

10. With the physical length and all other parameters unchanged, change the strip width to 4 mm and run the simulation again. Record the new characteristic impedance and total attenuation per unit length. Select **S-parameters** and record S₁₁ and S₂₁ at 3 GHz. Compare with the original design.

11. Keeping the same geometry as in Step 10, change the loss model to **Ideal lossless** and run the simulation. Compare the attenuation and S₂₁ at 3 GHz with the practical low-loss case in Step 10.

12. Return to **Design** mode and select **Low-loss PTFE-class**. Restore the practical loss model and use the same operating conditions and frequency sweep as in Steps 2–3. Run the simulation and compare the calculated strip width, physical length, guided wavelength, effective permittivity, and total attenuation per unit length with the FR-4 results. Summarize the effects of strip width, substrate material, and loss.

**Note:** After changing an input, run the simulation again when the status shows **Inputs changed — Run again**. Correct any highlighted input errors before proceeding. If results are partial, unavailable, or unsupported at a frequency, record the limitation instead of treating missing values as zero.
