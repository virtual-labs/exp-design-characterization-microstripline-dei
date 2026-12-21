# Theory

## 1. Introduction

A microstrip transmission line (microstripline) is a planar structure used to guide radio-frequency (RF) and microwave signals. It consists of a conducting strip on one surface of a dielectric substrate and a conducting ground plane on the opposite surface. The open structure allows microwave components to be fabricated on printed circuit boards. Microstrip lines are commonly used in microwave filters, impedance-matching networks, power dividers, antenna feed networks and integrated microwave circuits.

The electrical behaviour of a microstripline depends on its cross-sectional dimensions, substrate properties, conductor properties and operating frequency. Unlike an ordinary low-frequency circuit connection, a microstripline must be treated as a distributed transmission line when its length is electrically significant.

## 2. Structure and field distribution

The principal parameters of a uniform microstripline are:

| Symbol | Description | Unit |
| --- | --- | --- |
| $W$ | Width of the conducting strip | mm |
| $h$ | Substrate thickness (height) | mm |
| $t$ | Thickness of the conducting strip | µm |
| $\ell$ | Physical length of the line (labelled L in the simulation) | mm |
| $\varepsilon_r$ | Relative permittivity of the substrate | Dimensionless |
| $\tan\delta$ | Dielectric loss tangent | Dimensionless |
| $\sigma$ | Electrical conductivity of the conductor | S/m |
| $f$ | Operating frequency | GHz |

The electric field extends from the strip towards the ground plane when the strip is at a positive potential relative to ground. Near the strip edges, electric field lines bend and extend into the surrounding air. This is known as fringing. The magnetic field circulates around the current in the strip, with its direction determined by the right-hand rule; the return current flows in the ground plane.

Because the fields occupy both air and dielectric, the dominant microstrip mode is not a pure transverse electromagnetic (TEM) mode. When the transverse dimensions are small relative to the wavelength, the longitudinal components are small and propagation can be treated as approximately **quasi-TEM**. The electric and magnetic field diagrams in this experiment illustrate the transverse field pattern and direction for a representative instantaneous excitation. They do not represent calculated field intensity or a full electromagnetic field solution.

## 3. Effective permittivity and characteristic impedance

### Effective permittivity

The substrate relative permittivity $\varepsilon_r$ alone does not describe propagation, because part of the electric field is outside the substrate. An effective relative permittivity $\varepsilon_{\mathrm{eff}}$ is therefore used. In the quasi-static approximation for nonmagnetic dielectric material,

$$
\varepsilon_{\mathrm{eff}}(0)=\frac{C'_{\mathrm{diel}}}{C'_{\mathrm{air}}}
$$

where $C'_{\mathrm{diel}}$ is the capacitance per unit length of the same cross-section with the substrate present, and $C'_{\mathrm{air}}$ is its capacitance per unit length with the dielectric replaced by air.

For a conventional air-covered microstrip with $\varepsilon_r>1$, effective permittivity lies between that of air and the substrate in the quasi-static model. It is frequency-dependent in the dispersive model, even when the material permittivity is kept constant.

### Characteristic impedance

Characteristic impedance $Z_0$ is the voltage-to-current ratio of a single forward-travelling wave. It is not the DC resistance of the conducting strip and need not equal the input impedance of a finite, terminated line.

For a lossless or approximately low-loss transmission line,

$$
Z_0\approx\sqrt{\frac{L'}{C'}}
$$

where $L'$ and $C'$ are the inductance and capacitance per unit length.

The width-to-height ratio $W/h$ has a strong influence on $Z_0$. In the ordinary quasi-TEM design region, the following trends apply when other parameters are held constant:

- Increasing $W$ generally decreases $Z_0$.
- Increasing $h$ generally increases $Z_0$.
- Increasing $\varepsilon_r$ generally decreases $Z_0$ and reduces the guided wavelength.

The simulator uses the Hammerstad–Jensen quasi-static model with a finite strip-thickness correction and a Kirschning–Jansen-type dispersion implementation to estimate $Z_0(f)$ and $\varepsilon_{\mathrm{eff}}(f)$. Dispersion means that the impedance and propagation velocity can vary with frequency even for a fixed physical geometry. [1, 2]

## 4. Propagation characteristics and electrical length

For the dominant mode, the phase constant $\beta$, free-space wavelength $\lambda_0$, guided wavelength $\lambda_g$ and phase velocity $v_p$ are related by

$$
\lambda_0=\frac{c}{f},\qquad
\lambda_g=\frac{\lambda_0}{\sqrt{\varepsilon_{\mathrm{eff}}(f)}}
$$

$$
\beta=\frac{2\pi}{\lambda_g}
=\frac{2\pi f\sqrt{\varepsilon_{\mathrm{eff}}(f)}}{c}
$$

$$
v_p=\frac{\omega}{\beta}
=\frac{c}{\sqrt{\varepsilon_{\mathrm{eff}}(f)}}
$$

where $c=299\,792\,458\ \mathrm{m/s}$ is the speed of light in vacuum and $\omega=2\pi f$. The phase constant is expressed in rad/m.

The electrical length $\theta$ describes the phase accumulated by a travelling wave over a physical length $\ell$:

$$
\theta=\beta\ell \quad \text{(radians)}
$$

$$
\theta_{\mathrm{deg}}=360^\circ\frac{\ell}{\lambda_g}
$$

The required physical length for a specified electrical length is therefore

$$
\ell=\frac{\theta_{\mathrm{deg}}}{360^\circ}\lambda_g
$$

A quarter-wave line has electrical length $90^\circ$, while a half-wave line has electrical length $180^\circ$, at the frequency for which those lengths are specified.

The propagation **phase delay** is

$$
\tau_p=\frac{\beta\ell}{\omega}=\frac{\ell}{v_p}.
$$

In a dispersive line, phase delay is not generally equal to group delay, which is associated with the frequency derivative of phase.

In Design mode, the strip width is determined for the desired characteristic impedance at the operating frequency, and the physical length is then calculated for the specified electrical length. In Analysis mode, the width and physical length are known and the electrical characteristics are calculated. The physical dimensions remain fixed throughout a frequency sweep in either mode.

## 5. Loss and attenuation

The propagation constant of a lossy transmission line is

$$
\gamma=\alpha+j\beta
$$

where $\alpha$ is the amplitude attenuation constant in Np/m and $j=\sqrt{-1}$. A forward wave varies along the line as $e^{-\gamma z}$, with an amplitude factor $e^{-\alpha z}$.

### Conductor loss

The finite conductivity of the strip and ground plane causes ohmic loss. At microwave frequencies, skin effect concentrates current near conductor surfaces. For a good, nonmagnetic conductor, the skin depth $\delta_s$ and surface resistance $R_s$ are

$$
\delta_s=\sqrt{\frac{1}{\pi f\mu_0\sigma}},\qquad
R_s=\sqrt{\frac{\pi f\mu_0}{\sigma}}
$$

where $\mu_0$ is the permeability of free space. The simulator estimates conductor attenuation $\alpha_c$ using a smooth-conductor differential Wheeler model with the quasi-static geometry and impedance. This estimate requires sufficiently thick conducting material relative to skin depth, along with supported geometry.

### Dielectric loss

A lossy dielectric dissipates part of the electromagnetic energy as heat. Its loss tangent $\tan\delta$ characterizes this dissipation. For the low-loss microstrip model used in this experiment, dielectric attenuation is estimated by

$$
\alpha_d\approx
\frac{\pi}{\lambda_0}
\frac{\varepsilon_r}{\varepsilon_r-1}
\frac{\varepsilon_{\mathrm{eff}}(f)-1}
{\sqrt{\varepsilon_{\mathrm{eff}}(f)}}\tan\delta
\quad \text{(Np/m)}.
$$

The frequency-dependent effective permittivity is used here, while the selected substrate permittivity and loss tangent remain constant over the sweep. [1]

### Total propagation loss

The model includes conductor and dielectric contributions:

$$
\alpha=\alpha_c+\alpha_d.
$$

To convert attenuation from Np/m to dB/m,

$$
\alpha_{\mathrm{dB/m}}=20\log_{10}(e)\,\alpha
\approx8.686\,\alpha.
$$

The propagation loss over a physical length $\ell$ (in metres) is

$$
A_{\mathrm{line}}=8.686\,\alpha\ell \quad \text{(dB)}.
$$

This is the attenuation of a travelling wave due to propagation. The insertion loss of the complete two-port line may also include impedance-mismatch effects.

In ideal-lossless mode, both conductor and dielectric losses are set to zero by definition. Phase change and impedance mismatch may still occur.

## 6. Impedance matching and S-parameters

Microwave networks are commonly designed with a reference impedance of $50\ \Omega$. One reason for this standard is the practical compromise between power-handling capability and attenuation in coaxial transmission lines. Microstrip lines can be designed to interface with this standard. A characteristic impedance of $50\ \Omega$ is not an intrinsic property of every microstripline.

For a single interface between a real reference impedance $Z_{\mathrm{ref}}$ and a real line impedance $Z_0$, the reflection coefficient for a wave incident from the reference line is

$$
\Gamma=\frac{Z_0-Z_{\mathrm{ref}}}{Z_0+Z_{\mathrm{ref}}}.
$$

The complete microstripline in the experiment is a finite two-port network with equal reference impedances at its ports. Its scattering parameters are expressed in terms of incident and outgoing waves:

- $S_{11}$: input reflection coefficient with port 2 matched to its reference impedance.
- $S_{21}$: forward transmission coefficient under the same termination condition.

For the uniform-line model, let $x=e^{-\gamma\ell}$. Accounting for reflections at both reference-plane interfaces gives

$$
S_{11}=\frac{\Gamma(1-x^2)}{1-\Gamma^2x^2},
$$

$$
S_{21}=\frac{(1-\Gamma^2)x}{1-\Gamma^2x^2}.
$$

The plotted magnitudes in decibels are

$$
S_{ij,\mathrm{dB}}=20\log_{10}|S_{ij}|.
$$

The return loss and insertion loss are conventionally expressed as $-20\log_{10}|S_{11}|$ and $-20\log_{10}|S_{21}|$, respectively.

When $Z_0=Z_{\mathrm{ref}}$, the idealized uniform line has no reflections at its ports. In this matched condition, $S_{21}=e^{-\gamma\ell}$; for a lossless matched line, $|S_{21}|=1$ (0 dB). Impedance mismatch at the two ports can reduce transmission even in lossless mode. Reflections depend on electrical length as well as impedance, and may cancel at special frequencies. Therefore low $|S_{11}|$ at one frequency alone does not establish that the characteristic impedance equals the reference impedance. [3, 4]

## 7. Distributed equivalent circuit

A uniform transmission line may be represented by distributed series impedance and shunt admittance. For a small segment of length $\Delta z$, the series elements are $R'\Delta z$ and $L'\Delta z$, and the shunt elements are $G'\Delta z$ and $C'\Delta z$.

| Parameter | Physical meaning | Unit |
| --- | --- | --- |
| $R'$ | Series resistance per unit length | Ω/m |
| $L'$ | Series inductance per unit length | H/m |
| $G'$ | Shunt conductance per unit length | S/m |
| $C'$ | Shunt capacitance per unit length | F/m |

The general transmission-line equations for uniform distributed parameters give

$$
\gamma=\sqrt{(R'+j\omega L')(G'+j\omega C')},
$$

$$
Z_0=\sqrt{\frac{R'+j\omega L'}{G'+j\omega C'}}.
$$

In the low-loss approximation, $R'\ll\omega L'$ and $G'\ll\omega C'$. The simulator uses a real characteristic impedance and reports the following equivalent parameters at the operating frequency:

$$
L'\approx\frac{Z_0}{v_p},\qquad
C'\approx\frac{1}{Z_0v_p}
$$

$$
R'\approx2Z_0\alpha_c,\qquad
G'\approx\frac{2\alpha_d}{Z_0}.
$$

These values describe an equivalent low-loss model at that frequency; they are not a frequency-independent lumped circuit representation of the entire line over the sweep. [3]



